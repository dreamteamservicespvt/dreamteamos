import { Component, ErrorInfo, ReactNode } from "react";
import { RefreshCw, AlertTriangle, Loader2 } from "lucide-react";
import { fetchMissingPart, isLeaving, isMissingPart, reloadMended } from "@/services/deploymentReload";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  /** When this changes (the page's address), a failure is forgotten: one page that broke must not blank the others. */
  resetKey?: string;
}

interface State {
  error: Error | null;
  /** The page is about to reload by itself; a message would only flash. */
  recovering: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = { error: null, recovering: false };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { error, recovering: isLeaving() };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("[ErrorBoundary] Uncaught error:", error, errorInfo);
    if (isMissingPart(error) && fetchMissingPart(String(error?.message || error))) this.setState({ recovering: true });
    if (isLeaving()) this.speakUpLater();
  }

  public componentDidUpdate(before: Props) {
    if (this.state.error && !this.state.recovering && before.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  /** Still here long after the reload should have come (the browser asked, and the person stayed): say what happened. */
  private speakUpLater() {
    setTimeout(() => this.setState({ recovering: false }), 12_000);
  }

  private handleReload = () => {
    this.setState({ recovering: true });
    reloadMended(String(this.state.error?.message || ""));
    this.speakUpLater();
  };

  public render() {
    const { error, recovering } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    if (recovering) {
      return (
        <div className="min-h-[50vh] flex items-center justify-center" data-test="page-recovering">
          <Loader2 size={26} className="animate-spin text-primary/70" />
        </div>
      );
    }

    const missing = isMissingPart(error);
    const offline = missing && navigator.onLine === false;
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center p-6 text-center" data-test="page-error">
        <div className="w-12 h-12 rounded-full bg-amber-500/10 text-amber-500 flex items-center justify-center mb-4">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold mb-2">
          {offline ? "No Internet" : missing ? "This Page Did Not Load" : "Something Went Wrong"}
        </h2>
        <p className="text-muted-foreground text-sm max-w-md mb-6">
          {offline
            ? "Check your internet connection, then reload the page."
            : missing
              ? "A part of the app did not arrive. Reload the page to get it again."
              : (error.message || "An unexpected error occurred while loading this view.")}
        </p>
        <button
          onClick={this.handleReload}
          className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg font-medium shadow hover:opacity-90 transition-opacity"
        >
          <RefreshCw className="w-4 h-4" />
          Reload Page
        </button>
      </div>
    );
  }
}
