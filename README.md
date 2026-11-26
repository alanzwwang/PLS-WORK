# Thanksgiving Trivia Showdown: game server

This small server hosts the trivia game on your own computer. Everyone opens a web address
instead of a file, phones included, and all game traffic goes through your computer. No
outside game services are used.

## 1. Install Node.js (one time)
Download the **LTS** version from https://nodejs.org and install it.

## 2. Start the server
1. Unzip this folder.
2. Open a terminal in the folder:
   - **Windows:** open the folder, click the address bar, type `cmd`, and press Enter.
   - **Mac:** right-click the folder and choose "New Terminal at Folder".
3. Type these, pressing Enter after each:
   ```
   npm install
   npm start
   ```
   (`npm install` is only needed the first time.)
4. The server prints addresses like `http://192.168.1.23:3000`.

If your computer asks whether to allow network access for Node.js, click **Allow**.

## 3. Play
- **Host:** open `http://localhost:3000`, click **🔑 Host login** in the bottom-left corner,
  enter your host ID, and create a game. The dashboard shows the address players should use.
- **Players** (on the same Wi-Fi): open the `http://192.168.x.x:3000` address on their phone
  or laptop, then enter their name and the join code.

Keep the terminal window open during the game. Press **Ctrl+C** to stop the server.

## Saved results
When the host clicks **End game**, the final leaderboard is saved to `data/results.json`.
You can also view the results at `http://localhost:3000/api/results?key=YOURHOSTID`.

## Changing the host ID
1. Run `node hash.js NEWID` to get a hash.
2. Start the server with that hash:
   - **Mac:** `HOST_HASH=thehash npm start`
   - **Windows:** `set HOST_HASH=thehash && npm start`
3. Replace the `HOST_HASH` value near the top of the script in `public/index.html` with the
   same hash.

## Other settings
- **Port:** `PORT=8080 npm start` (Mac) or `set PORT=8080 && npm start` (Windows).
- **Playing over the internet** (not just home Wi-Fi): deploy this folder to any Node.js host
  that provides HTTPS, such as Render, Railway or Fly.io. The game uses secure connections
  automatically when the page is served over HTTPS.

## Good to know
- On home Wi-Fi the connection uses plain `http`, so it isn't encrypted. That's fine for a
  family game on your own network.
- The `thanksgiving-trivia.html` file still works by double-clicking it, without this server.
  In that mode it uses the free PeerJS service instead.
