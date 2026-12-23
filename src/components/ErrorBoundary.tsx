import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  scopeLabel?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Neočekávaná chyba v rozhraní.',
    };
  }

  override componentDidCatch(error: Error) {
    console.error(`[ui-boundary:${this.props.scopeLabel || 'app'}]`, error.message);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        data-testid="error-boundary-fallback"
        className="p-6 m-4 rounded-[12px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--text-primary)] space-y-3 max-w-xl"
      >
        <h2 className="font-display text-lg font-bold">
          {this.props.scopeLabel
            ? `Modul „${this.props.scopeLabel}“ narazil na chybu`
            : 'V aplikaci došlo k neočekávané chybě'}
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Rozhraní bylo bezpečně zachyceno. Můžete modul znovu načíst bez ztráty uložených dat na serveru.
        </p>
        <div className="font-mono text-xs text-[var(--text-muted)] break-all">
          {this.state.message}
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={this.handleReset}
            className="px-3 py-1.5 text-xs font-semibold rounded-[9px] bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer"
          >
            Zkusit znovu
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-3 py-1.5 text-xs font-medium rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-surface)] cursor-pointer"
          >
            Obnovit stránku
          </button>
        </div>
      </div>
    );
  }
}
