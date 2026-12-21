import React from 'react';
import { AlertTriangle, Copy, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  copied: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '', copied: false };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Uncaught app error:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleCopyError = async () => {
    try {
      await navigator.clipboard.writeText(
        `ChillaraLekka Error\nURL: ${window.location.href}\nMessage: ${this.state.message}`
      );
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#0B0F19] text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl glass-panel border border-rose-500/30 p-6 sm:p-8 text-center space-y-5 shadow-2xl">
          <div className="w-14 h-14 mx-auto rounded-3xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
            <AlertTriangle className="w-7 h-7" />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl font-black text-white">Something went wrong</h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              ChillaraLekka hit an unexpected snag. Your flat data in Supabase is safe — try reloading the app.
            </p>
          </div>

          {this.state.message && (
            <div className="p-3 rounded-2xl bg-slate-950/80 border border-white/10 text-[11px] font-mono text-rose-300 text-left break-words">
              {this.state.message}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleCopyError}
              className="flex-1 py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-bold text-slate-200 flex items-center justify-center gap-1.5 transition-all"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{this.state.copied ? 'Copied!' : 'Copy Details'}</span>
            </button>

            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 transition-all shadow-lg shadow-amber-500/20"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reload App</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
