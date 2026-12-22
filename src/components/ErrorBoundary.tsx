import { Button, Callout } from "@blueprintjs/core";
import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  resetKey?: string;
  title?: string;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("View error caught by ErrorBoundary:", error, info.componentStack);
  }

  componentDidUpdate(prevProps: Props): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  reset = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    const message = this.state.error.message || "Unexpected rendering error";
    return (
      <section className="panel stack" role="alert">
        <Callout intent="danger" icon="error" title={this.props.title ?? "This view hit an error"}>
          <p style={{ margin: "4px 0 8px" }}>{message}</p>
          <div className="row">
            <Button small intent="primary" icon="refresh" onClick={this.reset}>
              Try again
            </Button>
            <Button small icon="reset" onClick={() => window.location.reload()}>
              Reload terminal
            </Button>
          </div>
        </Callout>
      </section>
    );
  }
}
