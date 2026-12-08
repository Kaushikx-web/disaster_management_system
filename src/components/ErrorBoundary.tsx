import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected interface error occurred.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('AegisGrid ErrorBoundary caught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <main className="min-h-screen bg-[#F3F5F8] text-slate-900 dark:bg-[#090E17] dark:text-slate-100 flex items-center justify-center p-6">
          <section className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-sm">
            <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
              Command Center Recovery
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              A component error interrupted the live operational view. You can reload the console to restore telemetry.
            </p>
            <pre className="text-xs font-mono bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 overflow-x-auto text-[#FF551A]">
              {this.state.message}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-semibold bg-[#FF551A] text-white rounded-xl hover:bg-[#e84a14] transition-colors"
            >
              Reload Console
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
