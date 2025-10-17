Changelog

Unreleased

Added

- FaceDetectionSettings with runtime setSettings/getSettings (confidence, blink thresholds, smoothing)
- FPS and per-frame latency surfaced in FaceMetrics and UI
- UI sliders for confidence and blink thresholds in FaceDetectionDisplay
- Emotion Recognition test wired into AdvancedCognitiveAssessment
- Per-test stress metrics across cognitive tests (Stroop/GoNoGo/Emotion). AdvancedCognitiveAssessment now emits stressScore, stressLevel, confidence per test.
- Aggregate cognitive stress display on results screen with brief rationale.
- Server-side support for cognitiveResults in risk calculation.
- Added Timed Math Stress test replacing Emotion Recognition for improved stress sensitivity.
- Go/No-Go auto-start and external-test flow fixes to ensure progression across tests.
- Face analysis calibration with adaptive baseline, rolling stress trend, and enhanced smoothing.
- Local stress aggregation pipeline combining cognitive, facial, and self-report inputs with rationale.

Changed

- EMA smoothing and temporal median filter to reduce jitter and false results
- Watchdog to switch to simulated fallback if MediaPipe stops producing results
- Vite config: disable runtime error overlay in production, lower logLevel
- Go/No-Go keyboard handling tightened to accept SPACE only during trials
- Stroop test fast mode defaults to fewer trials for quicker start
- Reduced warmups and inter-trial delays for faster start (AdvancedCognitiveAssessment, EmotionRecognitionTest)
- Risk recalculation triggers when cognitive results are submitted (prevents false pending)
- Basic path now proceeds without advanced cognitiveResults; stroop trials are submitted to server for scoring.
- Go/No-Go stimulus engine now maintains rich randomness with quota balancing and post-miss recovery.
- Timed Math Stress progression refactored to use immutable refs (no resets after unanswered prompts).
- Results screen surfaces aggregated stress score, confidence, and contributing signals.

Fixed

- Reduced console noise by gating debug logs with VITE_DEBUG in DEV
- Safer event typing in FaceDetectionDisplay for input handlers
- AdvancedCognitiveAssessment: fixed Unknown test type by correcting switch case to `emotion_recognition`
- PreTradeGate config: replaced unsupported `includeWorkingMemory` with `includeEmotionRecognition`
- Results view no longer shows false "pending" when all tests are complete and results submitted
- Fixed stall after Test #1 by allowing external tests to render even if internal trial engine is idle, and by skipping internal trial start for external tests.
- Go/No-Go: stabilized ISI, added watchdog + timeout hygiene to prevent red lock and rapid symbol floods.
- Math Stress: fixed input validation, stabilized trial progression with single-flight guard, prevented rewinds/jumps, improved contrast.
- Assessment completion: relaxed internal validation and synthesized fallback to prevent "No trial data available" errors; external results passed synchronously to completion.
- Go/No-Go: resolved color/state mismatch after misses by rebalancing per-trial quotas and recent outcome rules.
- Math Stress: eliminated restart-on-miss by driving index from authoritative trial history.

File Map

- Modified: client/src/components/AdvancedCognitiveAssessment.tsx — add stress metrics per test, faster timings
- Modified: client/src/components/EmotionRecognitionTest.tsx — faster warmup/timeouts
- Modified: client/src/components/RiskDisplay.tsx — added Overall Cognitive Stress visualization + rationale
- Modified: client/src/components/PreTradeGate.tsx — aggregates local stress signals and surfaces summary
- Modified: client/src/components/GoNoGoTest.tsx — adaptive randomization with quota tracking
- Modified: client/src/components/StressMathTest.tsx — refactored progression with tokenized timeouts
- Modified: server/services/emotionGuard.ts — include cognitiveResults in signals; recalc risk on cognitive updates
- Modified: server/services/riskScoring.ts — incorporate cognitiveResults into cognitive risk analysis
- Modified: client/src/components/FaceDetectionDisplay.tsx — displays calibration/trend status
- Modified: client/src/lib/faceDetection.ts — adaptive baseline calibration and stress trending
- Added: client/src/utils/stressAggregation.ts — combines cognitive, facial, self-report into overall summary
