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
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false });
    this.props.onRetry?.();
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback !== undefined) {
        return this.props.fallback;
      }
      return (
        <Card padding="lg" className="my-4 py-10 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-[var(--status-danger-text)] mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <h3 className="type-section-title">
              {this.props.title ?? 'Unable to load this view'}
            </h3>
            <p className="type-body-sm max-w-md mx-auto">
              {this.props.description ??
                'A rendering or module loading error occurred. Try reloading this section.'}
            </p>
          </div>
          <div>
            <Button size="sm" variant="secondary" onClick={this.handleReset}>
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Try Again
            </Button>
          </div>
        </Card>
      );
    }

    return this.props.children;
  }
}
