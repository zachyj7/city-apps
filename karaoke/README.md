# Karaoke

Paste a YouTube link: the video plays and the lyrics follow along, with a count-in before the singing starts.

- **Lyrics** come from [LRCLIB](https://lrclib.net) (free, no key), matched from the video's title, channel and length.
  **Change lyrics** searches by hand or takes pasted lyrics, plain or timed (LRC).
- **Timing**: music videos often have a longer intro than the album track. **Line up by tapping**, then tap the line you
  hear; or nudge with **Sooner** / **Later** (`[` and `]`). Tapping a line otherwise jumps the video to it.
- Lyrics without timing can be timed by tapping along once.
- The last 30 songs, with their lyrics and timing, are remembered on the device (localStorage `karaoke.songs`).
- `?v=<video id>` opens a song directly.

Some videos can't be played outside YouTube (the owner's choice); the page says so. Try another upload.

It's a static page, no server: `www/js/lyrics.js` finds and reads lyrics, `www/js/app.js` is the page.
Local: `python -m http.server 8180 -d karaoke/www`, then http://localhost:8180/ (YouTube refuses to play from a `file://` page).
