# Burner

Everyone spins a wheel of 201 underground artists, then gets 35 minutes to make a song in that artist's style. The host screen plays them all back, everyone votes, someone wins.

## Play from your PC

1. Install [Node.js](https://nodejs.org) (the LTS version).
2. For friends in other places, also install the free tunnel tool. Open a terminal and run `winget install --id Cloudflare.cloudflared`.
3. Double-click **Play online**. The host screen opens at a public link that works until you close the window. For a party on one Wi-Fi network, use **Play on same Wi-Fi** instead.
4. Open a room, then send people the link or let them scan the code.

The host screen makes the sound. Put it on the TV, or share that tab with audio in your call. Players can also tap "Play it on this device" to follow along on their own.

Type your name when you open a room and you play on the host screen too. Pick "Host without playing" if you only want to run it.

## Put it online for good

Upload this folder to a GitHub repo, then on [Render](https://render.com) choose New > Blueprint and pick the repo. `render.yaml` does the rest. On the free plan the site sleeps when nobody is using it and takes about a minute to wake, and a restart there erases games in progress, so download songs right after each game. Any host that runs Node works too: the start command is `node server.js`.

## How it plays

- **Wheel:** players tap SPIN one at a time, and every screen shows the same spin. If someone doesn't tap within about 12 seconds it spins for them. Each player gets one re-spin by default, until the host starts the clock.
- **Making:** players upload a song and a title, plus a cover if they have one. They can swap the file until time runs out. An upload that started in time is allowed to finish.
- **Listening and voting:** the host plays every song, then everyone votes for the best one. You can't pick your own, unless only two songs were turned in. Most votes wins, and ties share the win.
- **Results:** the host can download every song in one zip. Playing again deletes the last round's songs.

## Change things

- **Artists:** edit `artists.txt`, one `Name | Lane` per line, and restart. The lanes are switches in the lobby.
- **Time, re-spins and colors:** set them in the lobby. The colors change on everyone's screen.
- Songs are stored in the `data` folder and deleted 8 hours after a room goes quiet. Anyone who has a song's exact link can open it until then.
