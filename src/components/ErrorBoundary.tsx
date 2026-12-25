import { AnchorButton, Button, Callout } from "@blueprintjs/core";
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
    const moduleLoadFailed =
      /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Loading chunk .+ failed/i.test(
        message,
      );
    return (
      <section className="panel stack" role="alert">
        <Callout intent="danger" icon="error" title={this.props.title ?? "This view hit an error"}>
          <p className="my-1 mb-2">{message}</p>
          {moduleLoadFailed ? (
            <p>A page module could not be loaded. Reload the view to fetch the current version.</p>
          ) : null}
          <div className="row">
            {moduleLoadFailed ? (
              <AnchorButton small intent="primary" icon="refresh" href={window.location.href}>
                Reload view
              </AnchorButton>
            ) : (
              <Button small intent="primary" icon="refresh" onClick={this.reset}>
                Try again
              </Button>
            )}
            <Button small icon="reset" onClick={() => window.location.reload()}>
              Reload terminal
            </Button>
          </div>
        </Callout>
      </section>
    );
  }
}
