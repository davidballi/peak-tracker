import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

class AppBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className="px-4 pt-[calc(24px+env(safe-area-inset-top))] text-text">
        <p>Forge couldn’t display this screen.</p>
        <button className="min-h-[44px] text-accent active:text-bright" onClick={() => this.setState({ failed: false })}>
          Try again
        </button>
      </div>
    )
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppBoundary><App /></AppBoundary>
  </React.StrictMode>,
)
