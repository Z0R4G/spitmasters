# Spitballmasters

A browser-based, bird's-eye 3v3 spitball game. Steer the paper-and-straw launcher with WASD or the arrow keys, then aim and fire with the mouse. Practice mode supplies five local bots; multiplayer rooms sync movement and score hits over Socket.IO.

## Run locally

```sh
npm install
npm run dev
```

Open the Vite URL shown in the terminal. The development command runs the game client and multiplayer server together. Select **Multiplayer** to create a room, then share the four-character room code. Other players can enter that code to join; rooms hold up to six players.

For a production build, run `npm run build`, then `npm run server:start`. The server serves the built site and Socket.IO on port 3001. Set `PORT` to change the server port.

The arena uses a Three.js WebGL renderer with a tilted overhead camera and a low-resolution pixelated output. A browser with WebGL enabled is required.