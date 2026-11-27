import { getCode, setCode, status } from './api'

// Where the pairing code from FireAI's settings is pasted in, and tried out.

const form = document.getElementById('pair') as HTMLFormElement
const code = document.getElementById('code') as HTMLInputElement
const message = document.getElementById('message') as HTMLParagraphElement

void getCode().then((saved) => (code.value = saved))

form.addEventListener('submit', (e) => {
  e.preventDefault()
  message.dataset.tone = 'plain'
  message.textContent = 'Trying it…'
  setCode(code.value.trim())
    .then(status)
    .then((app) => {
      message.dataset.tone = 'good'
      message.textContent = `Connected to ${app.app}. You can close this tab.`
    })
    .catch((err: unknown) => {
      message.dataset.tone = 'bad'
      message.textContent = err instanceof Error ? err.message : String(err)
    })
})
