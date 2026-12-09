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
    <div className="px-4 py-2 border-t border-white/[0.07] bg-[#16171C] flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#E59A59]">
          <IconMoon size={13} />
          Cascade timeline
        </span>

        <div className="inline-flex flex-wrap items-center rounded-lg border border-white/[0.08] bg-[#18191E] p-0.5 gap-0.5">
          {triage.orderedCascadeWave.map((wave, idx) => {
            const isCurrent = activeWaveStep === idx;
            const isReached = activeWaveStep !== null && idx <= activeWaveStep;
            const stepLabel =
              wave.hop === 0 ? 'Origin (0s)' : `Wave ${wave.hop} (+${wave.hop * 18}s)`;
            return (
              <button
                key={wave.hop}
                type="button"
                onClick={() => {
                  setPlaying(false);
                  onChangeWaveStep(isCurrent ? null : idx);
                }}
                className={`btn-press rounded-[5px] px-2.5 py-0.5 text-[11.5px] font-medium tabular-nums ${
                  isCurrent
                    ? 'bg-[#E59A59]/20 text-[#F4F4F6]'
                    : isReached
                      ? 'bg-[#3ECF8E]/15 text-[#3ECF8E]'
                      : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
                }`}
              >
                {stepLabel}
              </button>
            );
          })}
        </div>

        <span className="text-[12px] text-[#71717A] hidden xl:inline">
          {currentWave
            ? `${currentWave.services.length} affected service(s) at +${currentWave.hop * 18}s`
            : `${triage.teamsSparedWakeup} downstream teams muted · only ${triage.rootOwnerTeam} paged`}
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
          className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[#F4F4F6] hover:bg-white px-3 py-1 text-[12px] font-medium text-[#131417]"
        >
          {playing ? <IconPause size={11} /> : <IconPlay size={11} />}
          {playing ? 'Pause' : 'Play timeline'}
        </button>
        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            onChangeWaveStep(null);
          }}
          className="btn-press inline-flex items-center gap-1 rounded-md border border-white/[0.09] bg-[#18191E] hover:border-white/25 px-2.5 py-1 text-[12px] text-[#A1A1AA] hover:text-[#F4F4F6]"
        >
          <IconRollback size={11} /> Reset
        </button>
      </div>
    </div>
  );
};
