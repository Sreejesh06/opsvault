import React, { useEffect, useState } from 'react';
import { Moon, Pause, Play, RotateCcw } from 'lucide-react';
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
    <div className="rounded-xl border border-[#1E2633] bg-[#0D131D] px-4 py-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-indigo-500/15 border border-indigo-400/30 px-2 py-0.5 text-[11px] font-mono text-indigo-300">
            <Moon className="w-3.5 h-3.5" />
            03:14 AM FLIGHT RECORDER
          </span>
          <span className="text-xs text-slate-300 font-mono">
            {currentWave
              ? `Replay T+${currentWave.hop * 18}s (Hop ${currentWave.hop}): ${currentWave.services.join(', ')}`
              : `Full cascade view · Root team: ${triage.rootOwnerTeam} · ${triage.teamsSparedWakeup} collateral on-call team(s) spared wakeup`}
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
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600/90 hover:bg-indigo-500 px-3 py-1 text-xs font-mono font-medium text-white transition"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {playing ? 'Pause Replay' : 'Replay Cascade'}
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              onChangeWaveStep(null);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-[#2A3446] bg-[#0B0E14] px-2.5 py-1 text-xs font-mono text-slate-300 hover:border-slate-500"
          >
            <RotateCcw className="w-3 h-3" /> Full Storm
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
              className={`rounded-md border px-2.5 py-1 text-[11px] font-mono transition ${
                isCurrent
                  ? 'border-indigo-400 bg-indigo-500/25 text-white'
                  : isReached
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-[#1E2633] bg-[#080B10] text-slate-400 hover:text-slate-200'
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
