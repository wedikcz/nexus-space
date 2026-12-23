import React, { useState } from 'react';
import {
  MODULE_GUIDES,
  ONBOARDING_TOUR_STEPS,
  type ExperienceLevel,
} from '../domain/beginnerGuide';
import type { ModuleId } from '../domain/types';

interface BeginnerContextBarProps {
  activeModule: ModuleId;
  level: ExperienceLevel;
  visible: boolean;
  tourStep: number | null;
  onToggleVisible: () => void;
  onChangeLevel: (level: ExperienceLevel) => void;
  onStartTour: () => void;
  onTourStepChange: (step: number | null) => void;
  onSelectModule: (mod: ModuleId) => void;
  onOpenHelp: () => void;
}

export const BeginnerContextBar: React.FC<BeginnerContextBarProps> = ({
  activeModule,
  level,
  visible,
  tourStep,
  onToggleVisible,
  onChangeLevel,
  onStartTour,
  onTourStepChange,
  onSelectModule,
  onOpenHelp,
}) => {
  const [stepsExpanded, setStepsExpanded] = useState(false);
  const guide = MODULE_GUIDES[activeModule];

  const activeTour =
    tourStep !== null && tourStep >= 0 && tourStep < ONBOARDING_TOUR_STEPS.length
      ? ONBOARDING_TOUR_STEPS[tourStep]
      : null;

  const handleMoveTour = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= ONBOARDING_TOUR_STEPS.length) {
      onTourStepChange(null);
      return;
    }
    const target = ONBOARDING_TOUR_STEPS[nextIdx];
    onTourStepChange(nextIdx);
    onSelectModule(target.moduleId);
  };

  if (!visible && !activeTour) {
    return null;
  }

  return (
    <div
      data-testid="contextual-guide-bar"
      className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 sm:px-6 py-2.5 text-xs space-y-2 shrink-0"
    >
      {/* Interactive New-User Onboarding Tour */}
      {activeTour && tourStep !== null && (
        <div
          role="region"
          aria-label="Kroková prohlídka aplikace"
          data-testid="onboarding-tour-card"
          className="p-3 rounded-[10px] border border-[var(--accent)] bg-[var(--accent-soft)] flex flex-col md:flex-row md:items-center justify-between gap-3"
        >
          <div className="min-w-0 space-y-1">
            <div className="font-mono text-[11px] font-semibold text-[var(--accent-text)]">
              {activeTour.title}
            </div>
            <p className="text-xs text-[var(--text-primary)] leading-relaxed">
              {level === 'beginner' ? activeTour.beginnerText : activeTour.operatorText}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {tourStep > 0 && (
              <button
                type="button"
                onClick={() => handleMoveTour(tourStep - 1)}
                className="px-2.5 py-1 text-xs rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                Zpět
              </button>
            )}
            {tourStep < ONBOARDING_TOUR_STEPS.length - 1 ? (
              <button
                type="button"
                data-testid="tour-next-btn"
                onClick={() => handleMoveTour(tourStep + 1)}
                className="px-3 py-1 text-xs font-semibold rounded-[7px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
              >
                Další krok
              </button>
            ) : (
              <button
                type="button"
                data-testid="tour-finish-btn"
                onClick={() => onTourStepChange(null)}
                className="px-3 py-1 text-xs font-semibold rounded-[7px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
              >
                Dokončit prohlídku
              </button>
            )}
            <button
              type="button"
              onClick={() => onTourStepChange(null)}
              className="px-2 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline cursor-pointer"
            >
              Přeskočit
            </button>
          </div>
        </div>
      )}

      {/* Contextual Dual-Mode Strip */}
      {visible && guide && (
        <div className="space-y-2">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-2 min-w-0">
              <span className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-[5px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--accent-text)] shrink-0">
                {level === 'beginner' ? 'Průvodce · Začátečník' : 'Průvodce · Operátor'}
              </span>
              <span className="font-semibold text-[var(--text-primary)] shrink-0">
                {guide.title}:
              </span>
              <span data-testid="guide-bar-summary" className="text-[var(--text-secondary)]">
                {level === 'beginner' ? guide.beginnerSummary : guide.operatorSummary}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div
                role="group"
                aria-label="Úroveň zobrazení návodů"
                className="inline-flex items-center p-0.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
              >
                <button
                  type="button"
                  data-testid="level-beginner-btn"
                  onClick={() => onChangeLevel('beginner')}
                  className={`px-2 py-0.5 text-[11px] rounded-[5px] cursor-pointer ${
                    level === 'beginner'
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] font-semibold'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Začátečník
                </button>
                <button
                  type="button"
                  data-testid="level-operator-btn"
                  onClick={() => onChangeLevel('operator')}
                  className={`px-2 py-0.5 text-[11px] rounded-[5px] cursor-pointer ${
                    level === 'operator'
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] font-semibold'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Operátor
                </button>
              </div>

              <button
                type="button"
                data-testid="guide-steps-toggle"
                onClick={() => setStepsExpanded((v) => !v)}
                className="px-2 py-0.5 text-[11px] rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                {stepsExpanded ? 'Skrýt kroky' : 'Jak postupovat'}
              </button>

              <button
                type="button"
                data-testid="start-tour-btn"
                onClick={onStartTour}
                className="px-2 py-0.5 text-[11px] rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--accent-text)] font-medium cursor-pointer"
              >
                Prohlídka
              </button>

              <button
                type="button"
                onClick={onOpenHelp}
                className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline cursor-pointer"
              >
                Slovníček
              </button>

              <button
                type="button"
                aria-label="Skrýt kontextového průvodce"
                onClick={onToggleVisible}
                className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Skrýt
              </button>
            </div>
          </div>

          {stepsExpanded && (
            <div
              data-testid="guide-bar-details"
              className="p-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] text-[var(--text-secondary)]"
            >
              {level === 'beginner' ? (
                <ol className="list-decimal list-inside space-y-1">
                  {guide.beginnerSteps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              ) : (
                <p className="font-mono leading-relaxed text-[var(--text-secondary)]">
                  {guide.operatorDetails}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
