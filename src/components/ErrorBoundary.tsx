import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("ErrorBoundary caught error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="border border-scarlet p-4">
          <div className="type-mono-strong text-[10.5px] tracking-[0.18em] uppercase text-scarlet mb-2">
            ERROR
          </div>
          <p className="type-body text-[14px] text-ink dark:text-bone">
            Component failed to load.{" "}
            <button
              onClick={() => this.setState({ hasError: false })}
              className="text-amber underline underline-offset-2 decoration-rule-strong/30 hover:decoration-amber"
            >
              Retry
            </button>
          </p>
        </div>
      );
    }

    return this.props.children;
  }
}
