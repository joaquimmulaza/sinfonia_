import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import '@fontsource-variable/outfit'
import '@fontsource/instrument-serif/400.css'
import '@fontsource/instrument-serif/400-italic.css'
import './index.css'
import { registerServiceWorker } from './lib/registerServiceWorker'
import { demoView, seedHome } from './demo'

const demo = new URLSearchParams(window.location.search).get('demo')
if (demo === 'inicio') seedHome()

ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
        {(demo && demo !== 'inicio' && demoView()) || <App />}
    </React.StrictMode>,
)

registerServiceWorker()
