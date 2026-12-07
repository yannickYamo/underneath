import { Component, type ReactNode } from 'react';

/** Keeps one act's failure inside that act: the rest of the page stays up. */
export class Boundary extends Component<{ name: string; children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch(err: Error) { console.error(`[${this.props.name}]`, err); }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <section className="act"><div className="wrap">
        <p className="kick">{this.props.name}</p>
        <p>This experiment stopped. <button type="button" className="btn" onClick={() => this.setState({ err: null })}>Restart it</button></p>
      </div></section>
    );
  }
}
