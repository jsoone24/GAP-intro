// Keeps one console cell from blanking the whole console when its view fails to start (for example
// a 3-D view without WebGL). Reset by changing `resetKey` (the episode id), and retried on a theme
// change, so a transient failure (a repaint racing a resource swap) does not stick.
import { Component, type ReactNode } from "react";
import { onThemeChange } from "../../../lib/flight/colors";

interface Props {
  children: ReactNode;
  resetKey: string;
  name: string;
}
interface State {
  failed: boolean;
  key: string;
}

export default class CellBoundary extends Component<Props, State> {
  state: State = { failed: false, key: this.props.resetKey };
  private unTheme: (() => void) | null = null;

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(
    props: Props,
    state: State,
  ): Partial<State> | null {
    return props.resetKey !== state.key
      ? { failed: false, key: props.resetKey }
      : null;
  }

  componentDidMount() {
    this.unTheme = onThemeChange(() => {
      if (this.state.failed) this.setState({ failed: false });
    });
  }

  componentWillUnmount() {
    this.unTheme?.();
  }

  componentDidCatch(err: unknown) {
    console.warn(`[console] ${this.props.name} failed:`, err);
  }

  render() {
    if (this.state.failed)
      return (
        <div className="flex h-full w-full items-center justify-center p-6">
          <p className="text-muted-foreground text-sm">{`The ${this.props.name} could not start in this browser.`}</p>
        </div>
      );
    return this.props.children;
  }
}
