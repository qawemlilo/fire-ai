import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import RadioWindow from './radio/RadioWindow'
import { IS_RADIO_WINDOW } from './radio/store'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* The same bundle serves the radio's own window, which shows only the player. */}
    {IS_RADIO_WINDOW ? <RadioWindow /> : <App />}
  </StrictMode>
)
