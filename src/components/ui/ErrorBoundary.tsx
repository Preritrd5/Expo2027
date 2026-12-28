import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button, Card } from './Primitives.tsx';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ReactNode;
  title?: string;
  description?: string;
  onRetry?: () => void;
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  errorMessage: string | null;
}

function isDynamicImportError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /Loading chunk [\w-]+ failed/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg)
  );
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, isChunkError: false, errorMessage: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const msg = error instanceof Error ? error.message : String(error ?? '');
    return {
      hasError: true,
      isChunkError: isDynamicImportError(error),
      errorMessage: msg ? msg.slice(0, 200) : null,
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkError: false, errorMessage: null });
    }
  }

  private handleReset = () => {
    if (this.state.isChunkError && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, isChunkError: false, errorMessage: null });
    this.props.onRetry?.();
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback !== undefined) {
        return this.props.fallback;
      }
      return (
        <Card padding="lg" className="my-4 py-10 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-(--status-danger-text) mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <h3 className="type-section-title">
              {this.props.title ??
                (this.state.isChunkError
                  ? 'Application update available'
                  : 'Unable to load this view')}
            </h3>
            <p className="type-body-sm max-w-md mx-auto">
              {this.state.isChunkError
                ? 'A newer version of Project Expo 2027 was deployed while this tab was open. Reload the page to fetch the latest modules.'
                : this.props.description ??
                  'A rendering or module loading error occurred. Try reloading this section.'}
            </p>
            {this.state.errorMessage && !this.state.isChunkError && (
              <p className="text-xs font-mono text-[var(--text-muted)] max-w-lg mx-auto break-words pt-1">
                {this.state.errorMessage}
              </p>
            )}
          </div>
          <div>
            <Button size="sm" variant="secondary" onClick={this.handleReset}>
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              {this.state.isChunkError ? 'Reload Page' : 'Try Again'}
            </Button>
          </div>
        </Card>
      );
    }

    return this.props.children;
  }
}
