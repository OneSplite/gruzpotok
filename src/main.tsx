import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { initializeTelegram, type TelegramWebApp } from './lib/telegram'

const root = createRoot(document.getElementById('root')!)

function render(telegram?: TelegramWebApp) {
  root.render(<StrictMode><App telegram={telegram} /></StrictMode>)
}

render()
void initializeTelegram().then(telegram => {
  if (telegram) render(telegram)
}).catch(() => {
  // The standard web cabinet has already been rendered.
})
