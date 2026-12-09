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
    <div className="surface-card px-4 py-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded bg-[#D25611]/12 border border-[#D25611]/30 px-2 py-0.5 text-[10px] font-mono tracking-[0.12em] uppercase text-[#E8804A]">
            <IconMoon size={12} />
            03:14 AM flight recorder
          </span>
          <span className="text-xs text-[#BEBEBE] font-mono tabular-nums">
            {currentWave
              ? `Replay T+${currentWave.hop * 18}s (Hop ${currentWave.hop}): ${currentWave.services.join(', ')}`
              : `Full cascade · Owner team ${triage.rootOwnerTeam} · ${triage.teamsSparedWakeup} collateral team(s) kept asleep`}
          </span>
        </div>

        <div className="flex items-center gap-2">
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
            className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#FAFAFA] hover:bg-[#E5E5E5] px-3 py-1 text-xs font-mono text-[#0A0A0A] transition-colors duration-150"
          >
            {playing ? <IconPause size={12} /> : <IconPlay size={12} />}
            {playing ? 'Pause replay' : 'Replay cascade'}
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              onChangeWaveStep(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/10 bg-[#0B0B0B] hover:border-white/25 px-2.5 py-1 text-xs font-mono text-[#BEBEBE] transition-colors duration-150"
          >
            <IconRollback size={12} /> Full storm
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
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
              className={`rounded-[6px] border px-2.5 py-1 text-[11px] font-mono tabular-nums transition-colors duration-150 ${
                isCurrent
                  ? 'border-[#E8804A] bg-[#D25611]/20 text-[#FAFAFA]'
                  : isReached
                    ? 'border-[#00C950]/40 bg-[#00C950]/10 text-[#00C950]'
                    : 'border-white/[0.08] bg-[#0B0B0B] text-[#737373] hover:text-[#BEBEBE]'
              }`}
            >
              T+{wave.hop * 18}s · Hop {wave.hop} ({wave.services.length})
            </button>
          );
        })}
      </div>
    </div>
  );
};
