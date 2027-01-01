import { Component } from 'react'
import type { ReactNode, ErrorInfo } from 'react'
import { RefreshCw, ArrowLeft } from 'lucide-react'

type Props = {
  children: ReactNode
}

type State = {
  failed: boolean
}

export class ScreenBoundary extends Component<Props,State> {
  state: State = {
    failed: false,
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    console.error('GP14 rendering error:', error.name)
  }

  render() {
    if (this.state.failed) {
      return (
        <section className="gp14-fallback">
          <h2>Не удалось открыть экран</h2>

          <p>
            Перевозки и сохранённые сообщения остаются на сервере.
          </p>

          <button
            type="button"
            className="gp13-primary"
            onClick={() => this.setState({ failed: false })}
          >
            <RefreshCw size={22} />
            Попробовать снова
          </button>

          <button
            type="button"
            className="gp13-secondary"
            onClick={() => window.location.reload()}
          >
            <ArrowLeft size={22} />
            Вернуться на главную
          </button>
        </section>
      )
    }

    return this.props.children
  }
}
