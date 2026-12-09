import React, { useState } from 'react';
import { IconAlert, IconCheck, IconClose, IconLayers } from './StudioIcons';
import { BYO_STACK_TEMPLATES, buildSeedFromCustomStack } from '../lib/byoCompiler';
import type { SeedBundle } from '../lib/relateEngine';

interface Props {
  open: boolean;
  onClose: () => void;
  onConnectWorkspace: (workspaceName: string, seed: SeedBundle) => void;
}

type FileTab = 'compose' | 'env' | 'runbooks';

export const ConnectStackModal: React.FC<Props> = ({ open, onClose, onConnectWorkspace }) => {
  const initialTpl = BYO_STACK_TEMPLATES[0];
  const [selectedTplId, setSelectedTplId] = useState(initialTpl.id);
  const [workspaceName, setWorkspaceName] = useState(initialTpl.workspaceName);
  const [composeYaml, setComposeYaml] = useState(initialTpl.composeYaml);
  const [envText, setEnvText] = useState(initialTpl.envText);
  const [runbookMd, setRunbookMd] = useState(initialTpl.runbookMd);
  const [activeTab, setActiveTab] = useState<FileTab>('compose');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  function applyTemplate(id: string) {
    const tpl = BYO_STACK_TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    setSelectedTplId(tpl.id);
    setWorkspaceName(tpl.workspaceName);
    setComposeYaml(tpl.composeYaml);
    setEnvText(tpl.envText);
    setRunbookMd(tpl.runbookMd);
    setError(null);
  }

  function handleConnect() {
    setError(null);
    try {
      const name = workspaceName.trim() || 'My Custom Stack';
      const seed = buildSeedFromCustomStack(name, composeYaml, envText, runbookMd);
      onConnectWorkspace(name, seed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0E12]/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Connect your Docker Compose stack"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl surface-window overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-white/[0.08] bg-[#15161B] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <IconLayers size={16} className="text-[#E59A59]" />
            <div>
              <h2 className="text-[15px] font-semibold text-[#F4F4F6]">Connect your own service stack</h2>
              <p className="text-[12px] text-[#A1A1AA]">
                Runs 100% inside your browser tab via WebAssembly — nothing is uploaded.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-white/[0.08] text-[#71717A] hover:text-[#F4F4F6]"
            aria-label="Close connect stack modal"
          >
            <IconClose size={15} />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto bg-[#18191E]">
          {/* Quick Starter Templates */}
          <div className="space-y-1.5">
            <div className="text-[12px] font-medium text-[#A1A1AA]">Start from a template or paste your own files</div>
            <div className="grid sm:grid-cols-3 gap-2">
              {BYO_STACK_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl.id)}
                  className={`btn-press text-left rounded-lg border p-2.5 ${
                    selectedTplId === tpl.id
                      ? 'bg-[#262932] border-[#E59A59]/50 text-[#F4F4F6]'
                      : 'bg-[#15161B] border-white/[0.08] text-[#A1A1AA] hover:text-[#F4F4F6]'
                  }`}
                >
                  <div className="text-[12.5px] font-semibold text-[#F4F4F6]">{tpl.label}</div>
                  <div className="text-[11px] text-[#71717A] line-clamp-2 mt-0.5">{tpl.description}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-[1fr_auto] gap-3 items-end">
            <div>
              <label htmlFor="byo-workspace-name" className="block text-[12px] font-medium text-[#A1A1AA] mb-1">
                Workspace name
              </label>
              <input
                id="byo-workspace-name"
                type="text"
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                className="w-full rounded-md border border-white/[0.1] bg-[#15161B] px-3 py-1.5 text-[13px] font-medium text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
              />
            </div>

            <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#15161B] p-0.5 text-[12px] font-mono">
              {(
                [
                  { id: 'compose', label: 'docker-compose.yml' },
                  { id: 'env', label: '.env (redacted)' },
                  { id: 'runbooks', label: 'runbooks.md' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`btn-press px-2.5 py-1 rounded-[6px] ${
                    activeTab === t.id ? 'bg-[#262932] text-[#F4F4F6]' : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {activeTab === 'compose' && (
            <textarea
              aria-label="docker-compose.yml contents"
              rows={11}
              value={composeYaml}
              onChange={(e) => setComposeYaml(e.target.value)}
              spellCheck={false}
              className="w-full rounded-lg border border-white/[0.1] bg-[#15161B] p-3 font-mono text-[12px] text-[#3ECF8E] focus:outline-none focus:border-[#E59A59]"
            />
          )}
          {activeTab === 'env' && (
            <textarea
              aria-label=".env variable keys"
              rows={11}
              value={envText}
              onChange={(e) => setEnvText(e.target.value)}
              spellCheck={false}
              className="w-full rounded-lg border border-white/[0.1] bg-[#15161B] p-3 font-mono text-[12px] text-[#E59A59] focus:outline-none focus:border-[#E59A59]"
            />
          )}
          {activeTab === 'runbooks' && (
            <textarea
              aria-label="Markdown runbooks"
              rows={11}
              value={runbookMd}
              onChange={(e) => setRunbookMd(e.target.value)}
              spellCheck={false}
              className="w-full rounded-lg border border-white/[0.1] bg-[#15161B] p-3 font-mono text-[12px] text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
            />
          )}

          {error && (
            <div className="rounded-lg border border-[#F06E6E]/40 bg-[#F06E6E]/10 px-3 py-2 text-[12.5px] text-[#F06E6E] flex items-center gap-2">
              <IconAlert size={14} /> {error}
            </div>
          )}

          <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-[12px] text-[#3ECF8E]">
              <IconCheck size={13} /> Switches Incidents, Deploy Checks, Runbooks &amp; Service Map to your stack
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="btn-press px-3.5 py-2 rounded-md border border-white/[0.1] bg-[#15161B] text-[12.5px] font-medium text-[#A1A1AA] hover:text-[#F4F4F6]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConnect}
                className="btn-press inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#F4F4F6] hover:bg-white text-[13px] font-medium text-[#131417]"
              >
                <IconLayers size={13} /> Open as active workspace
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
