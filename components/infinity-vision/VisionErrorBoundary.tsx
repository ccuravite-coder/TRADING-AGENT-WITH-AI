'use client';

import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export interface VisionErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  theme?: 'light' | 'dark';
  resetKey?: string | number;
  compact?: boolean;
  onReset?: () => void;
}

interface VisionErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * React Error Boundary isolating TradingView Lightweight Charts v4.2 primitives,
 * portal full-screen containers, Vision Tools modals, and confluence cards so transient
 * state or disposal race conditions degrade gracefully without crashing the workspace.
 */
export class VisionErrorBoundary extends Component<
  VisionErrorBoundaryProps,
  VisionErrorBoundaryState
> {
  public state: VisionErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): VisionErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering failure inside Vision Tools module.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    if (typeof console !== 'undefined') {
      console.error('[VisionErrorBoundary]', this.props.title || 'Vision Component', error, errorInfo);
    }
  }

  public componentDidUpdate(prevProps: VisionErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onReset?.();
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isLight = this.props.theme === 'light';
    const compact = Boolean(this.props.compact);

    return (
      <div
        role="alert"
        className={`flex flex-col items-center justify-center text-center rounded-xl border ${
          compact ? 'p-4 gap-2 min-h-[120px]' : 'p-6 gap-3 min-h-[240px] w-full h-full'
        } ${
          isLight
            ? 'bg-rose-50/90 border-rose-200 text-slate-800'
            : 'bg-terminal-950/95 border-rose-500/35 text-slate-200'
        }`}
      >
        <div className="flex items-center gap-2 text-rose-500 font-mono text-xs font-bold uppercase tracking-wider">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{this.props.title || 'Vision Chart / Modal Safe Recovery'}</span>
        </div>
        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 max-w-md break-words">
          {this.state.errorMessage}
        </p>
        <button
          type="button"
          onClick={this.handleReset}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Recover View</span>
        </button>
      </div>
    );
  }
}

export default VisionErrorBoundary;
