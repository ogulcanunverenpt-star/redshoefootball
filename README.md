# RedShoe Football

Browser 3D football (Three.js client in `redshoeson/`) with a JWT-authenticated REST API, a Socket.IO lobby and 1v1 invites, and PeerJS video rooms.

## Build and run

```bash
npm install          # also installs redshoeson/ and builds dist/
npm run build        # rebuilds dist/ (public/ -> dist/, redshoeson -> dist/game/)
npm start            # serves dist/ and the API on PORT (default 4000)
```

Everything the browser needs lives in `dist/`: the pages (`/`, `/login.html`, `/lobby.html`, `/meet.html`), the game at `/game/`, and the API under `/api/*`.

For Android (Capacitor), `capacitor.config.ts` uses `dist/` as `webDir`. The native app calls the API at `apiBase` (localStorage), defaulting to `https://gamebler.xyz`.

## Older notes (outdated)

The text below predates the JWT/dist conversion and is kept for reference only.

This project demonstrates:

- Local authentication with Passport
- User registration and login
- Password hashing with bcryptjs
- Protected dashboard route
- Flash messages for validation and auth feedback
- EJS views with a Bootstrap-powered UI

## Version

2.0.0

## Requirements

- Node.js 22 or newer recommended
- npm
- MongoDB Atlas or a local MongoDB database

## Installation

```sh
npm install
```

## MongoDB Setup

Open `config/keys.js` and replace the placeholder MongoDB URI with your own local or Atlas connection string.

Example local URI:

```js
const dbPassword = 'mongodb://127.0.0.1:27017/node_passport_login';

module.exports = {
  mongoURI: dbPassword
};
```

For MongoDB Atlas, use the connection string from your Atlas dashboard and make sure your database username, password, and network access settings are correct.

> Do not commit real database credentials to GitHub.

## Running the App

```sh
npm start
```

For development with automatic restarts:

```sh
npm run dev
```

### Multiplayer deployment

The game, chat, rooms, and PeerJS signaling use in-memory state and require a
single persistent Node.js server. Deploy this repository as one Railway
instance (the included `railway.json` starts `node app.js`), and point the
game domain directly to that service. The server listens on `PORT`, or 4000
locally. Ensure the proxy permits WebSocket upgrades and long polling. Multiple
instances require shared game state and Socket.IO coordination; sticky sessions
alone do not synchronize the game. SQLite data also needs persistent storage.

Vercel Function instances have bounded lifetimes and independent memory, so
the current game engine cannot reliably run there without a shared-state
redesign. Deploying a new build or changing DNS does not migrate live state.

Then visit:

```text
http://localhost:4000
```

## Routes

- `GET /` - welcome page
- `GET /users/register` - register page
- `POST /users/register` - create a user
- `GET /users/login` - login page
- `POST /users/login` - authenticate a user
- `GET /dashboard` - protected dashboard
- `GET /users/logout` - logout

## Scripts

```sh
npm start
npm run dev
```

## Dependencies

This project uses current major versions of the main packages, including Express 5, EJS 5, Mongoose 9, Passport 0.7, and Bootstrap 5.
