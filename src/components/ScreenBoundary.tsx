// Keeps a screen's crash inside the screen: a render error (or a lazy chunk that fails to load) shows a contained
// error state where the screen was, and the shell, its nav and the other screens keep working.
import { Component, type ReactNode } from 'react'

export class ScreenBoundary extends Component<{ what: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <section data-screen-error={this.props.what}>
      <div className="card card-b sub" role="alert">{this.props.what} could not be shown: it hit an error. The rest of the console still works; reload the page to try again.</div>
    </section>
  }
}
