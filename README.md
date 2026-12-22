# Glossos

Learn a language by talking. A High ArchyTech app.

- **Talk:** a live voice conversation with a tutor who corrects you as you go
- **Lens:** point your camera at something and learn its name
- **Assist:** listens to a real conversation and helps you reply
- **Chat**, **Write** and **Scribe:** practice by text, get your writing corrected, transcribe audio
- **Offline:** Chat and Write with a private model on your device
- **Your progress:** past conversations, mistakes to practice and saved words

## Run it locally

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in the Gemini and Firebase values
3. `npm run dev`, then open http://localhost:3001

`npm test` runs the tests and `npm run build` makes the production build.

## Deploy

The site and its server functions run on Netlify. See [docs/NETLIFY_DEPLOY.md](docs/NETLIFY_DEPLOY.md).
Database access rules are in [firestore.rules](firestore.rules).
