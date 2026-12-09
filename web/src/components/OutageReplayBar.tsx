import React, { useEffect, useState } from 'react';
import { IconMoon, IconPause, IconPlay, IconRollback } from './StudioIcons';
import type { StormTriageResult } from '../lib/relateEngine';

interface Props {
  triage: StormTriageResult;
  activeWaveStep: number | null;
  onChangeWaveStep: (step: number | null) => void;
}

export const OutageReplayBar: React.FC<Props> = ({
  triage,
  activeWaveStep,
  onChangeWaveStep,
}) => {
  const [playing, setPlaying] = useState(false);
  const totalSteps = triage.orderedCascadeWave.length;

  useEffect(() => {
    setPlaying(false);
    onChangeWaveStep(null);
  }, [triage.windowId, onChangeWaveStep]);

  useEffect(() => {
    if (!playing || totalSteps === 0) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const intervalMs = reduced ? 1400 : 900;

    const timer = window.setInterval(() => {
      onChangeWaveStep(
        activeWaveStep === null
          ? 0
          : activeWaveStep + 1 < totalSteps
            ? activeWaveStep + 1
            : null,
      );
      if (activeWaveStep !== null && activeWaveStep + 1 >= totalSteps) {
        setPlaying(false);
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [playing, activeWaveStep, totalSteps, onChangeWaveStep]);

  const currentWave =
    activeWaveStep !== null ? triage.orderedCascadeWave[activeWaveStep] ?? null : null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#E59A59]">
          <IconMoon size={12} />
          03:14 AM flight recorder
        </span>

        <div className="inline-flex items-center rounded-md border border-white/[0.08] bg-[#18191E] p-0.5 gap-0.5">
          {triage.orderedCascadeWave.map((wave, idx) => {
            const isCurrent = activeWaveStep === idx;
            const isReached = activeWaveStep !== null && idx <= activeWaveStep;
            return (
              <button
                key={wave.hop}
                type="button"
                onClick={() => {
                  setPlaying(false);
                  onChangeWaveStep(isCurrent ? null : idx);
                }}
                className={`rounded-[4px] px-2 py-0.5 text-[11px] font-mono tabular-nums transition-colors duration-150 ${
                  isCurrent
                    ? 'bg-[#E59A59]/20 text-[#F2F3F5]'
                    : isReached
                      ? 'bg-[#3ECF8E]/15 text-[#3ECF8E]'
                      : 'text-[#71717A] hover:text-[#A1A1AA]'
                }`}
              >
                T+{wave.hop * 18}s · H{wave.hop} ({wave.services.length})
              </button>
            );
          })}
        </div>

        <span className="text-[11px] font-mono text-[#71717A] tabular-nums hidden xl:inline">
          {currentWave
            ? `Replay T+${currentWave.hop * 18}s (Hop ${currentWave.hop}): ${currentWave.services.join(', ')}`
            : `${triage.teamsSparedWakeup} team(s) spared · owner ${triage.rootOwnerTeam}`}
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            if (playing) {
              setPlaying(false);
            } else {
              if (activeWaveStep === null || activeWaveStep >= totalSteps - 1) {
                onChangeWaveStep(0);
              }
              setPlaying(true);
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-md bg-[#EDEDEF] hover:bg-white px-2.5 py-1 text-[11px] font-medium text-[#141519] transition-colors duration-150"
        >
          {playing ? <IconPause size={11} /> : <IconPlay size={11} />}
          {playing ? 'Pause' : 'Replay cascade'}
        </button>
        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            onChangeWaveStep(null);
          }}
          className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#18191E] hover:border-white/20 px-2 py-1 text-[11px] text-[#A1A1AA] hover:text-[#F2F3F5] transition-colors duration-150"
        >
          <IconRollback size={11} /> Reset
        </button>
      </div>
    </div>
  );
};
