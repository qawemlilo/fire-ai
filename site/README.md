# FireAI's public pages

Three static pages for the app's Google OAuth consent screen and anyone who wants to know what
the app is: `index.html` (home), `privacy.html` and `terms.html`. Plain HTML and one stylesheet,
with no scripts and nothing loaded from elsewhere, so the folder can be hosted as it is on any
static host.

Before publishing, replace these everywhere they appear:

| Placeholder         | Replace with                                     |
| ------------------- | ------------------------------------------------ |
| `{{OPERATOR_NAME}}` | The person or company that publishes the app     |
| `{{CONTACT_EMAIL}}` | A public address for questions                   |
| `{{GOVERNING_LAW}}` | The country or state whose law governs the terms |

The privacy policy describes what the app does today. When the app starts talking to a new
service, or asks Google for different access (`SCOPES` in `src/main/connectors/google/auth.ts`),
update `privacy.html` in the same change.
