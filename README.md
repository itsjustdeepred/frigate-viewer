# Frigate Viewer

A Samsung TV app for [Frigate](https://frigate.video), the open source NVR. It shows your cameras live, the events
Frigate has found, what you saved, a search by object or by description and a timeline of each camera's day, all with
the TV remote. It can follow more than one Frigate at once.

Frigate Viewer is not an official Frigate app and is not affiliated with Frigate, Inc.

![The cameras](docs/screenshots/live.png)

![A camera full screen](docs/screenshots/camera.png)

The screenshots come from a made-up Frigate (`dev/`), with public domain photos in place of real cameras.

## What it shows

A rail on the left opens the pages. **Live** is a grid of every camera Frigate shows on its own dashboard, in
Frigate's order, each one a still that refreshes about every second and a half. OK opens a camera full screen with
live video; left and right, or the channel keys, move to the next camera, and the number keys 1 to 9 jump straight to
one. The video is go2rtc's MSE stream, which Frigate already serves: H.264 and, on the TVs that play it, H.265. Until
it starts, and whenever it cannot, the app shows a fresh picture twice a second and says so in the corner, and tries
the video again a few times.

If the TV reports a video decoding error, the player falls back to pictures. Back on Live, the camera stays in
its usual position with a Disabled badge. Select it to see what happened. **Try again** clears the badge and
retries that stream. **Close** returns to the grid. This choice is saved on this TV for each server, camera and
stream. Network interruptions do not disable a camera. Recordings remain available.

**Events** lists Frigate's reviews of the last seven days, newest first, with their thumbnail, camera, time and what
was seen: all of them, the alerts only or the detections only, and how many came in the last 24 hours. OK plays the recording. A red dot on
the rail means there are alerts nobody has marked as reviewed in Frigate.

![Events](docs/screenshots/events.png)

**Saved** has the exports made in Frigate and the events kept there with the star. **Search** lists the events of an
object (a person, a car, a dog, whatever Frigate has seen) or, when Frigate's semantic search is on, of a description
typed with the TV keyboard. Names from face recognition show next to the object.

![Search](docs/screenshots/search.png)

**Timeline** shows one camera and one of the last seven days on a bar, with the recorded hours and the events. Left
and right move a cursor by five minutes, the channel keys jump to the next or the previous event, and OK plays the
recording from there, or from the first recorded moment after it. It lists the cameras that keep whole days
(continuous or motion recording); when none does, those that keep at least their events.

![Timeline](docs/screenshots/timeline.png)

Recordings play as HLS when the TV can, as an mp4 otherwise.

![Saved](docs/screenshots/saved.png)

## The remote

| Where | Key | What it does |
| --- | --- | --- |
| Everywhere | Arrows, OK | Move and open |
| Everywhere | Back | To the rail, then to Live, then out of the app |
| Live | 1 to 9 | Open that camera full screen |
| A camera full screen | Left, right, channel up and down | The camera before or after |
| A recording | OK or play/pause | Pause and resume |
| A recording | Left, right, rewind, fast forward | Ten seconds back or ahead |
| Timeline bar | Left, right | Five minutes back or ahead |
| Timeline bar | Channel up and down, rewind, fast forward | The event after or before |
| Timeline bar | OK | Play from the cursor |

## More than one Frigate

Servers, at the bottom of the rail, lists the Frigate servers the app follows, adds one and changes or removes the
others. With two or more, the top bar picks all of them or just one, and every page follows that choice. A server that
does not answer is marked in red and tried again every 20 seconds; the others keep working.

![Servers](docs/screenshots/servers.png)

The first start opens the same form: a name, the address of Frigate, and an optional user and password. Test checks
the address and says what is wrong when it does not work: nothing answering, something that is not Frigate, a login
that is needed or refused, no cameras.

![First start](docs/screenshots/setup.png)

The app follows the TV's language: English, Italian, Spanish, French, Portuguese or German (English for any other).

## Which port

Port 5000 is Frigate's port without a login, meant for the local network: the simplest choice when the TV is on the
same network as Frigate. Port 8971 asks for a login; the app logs in with `/api/login` and Frigate keeps the session
in a cookie. Two things to know about 8971: Frigate serves it over HTTPS with its own certificate by default, which the
TV will not accept, so it needs a real certificate or TLS turned off in Frigate's config; and the live video uses a
WebSocket, which only carries the login if the TV sends the cookie with it. When it does not, the camera still shows,
with pictures in place of video.

The servers, users and passwords are kept in the app's own storage on the TV, so it can log in again when the session
ends. Apart from that login, the app only reads from Frigate: it never marks a review as seen, deletes or changes
anything.

## Install

Download `FrigateViewer.wgt` from the [releases](https://github.com/itsjustdeepred/frigate-viewer/releases) and install
it with [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung), or any tool that signs and installs a `.wgt` on a
Samsung TV. Then open it and add your Frigate.

Frigate Viewer was tested on a Samsung TV with Tizen 9.0 and Frigate 0.18.3.

## Build and preview

```
scripts/build.sh                  # dist/FrigateViewer.wgt (unsigned)
node assets/make-ship.js          # assets/icon.svg and app/ship.svg
scripts/make-icon.sh              # app/icon.png, from assets/icon.svg
python3 dev/make-demo.py          # once: the pictures of the made-up Frigate (public domain photos)
node dev/fake-frigate.mjs 5055    # the made-up Frigate on http://127.0.0.1:5055 (add "cabin" for a second one)
```

`dev/drive.mjs` opens the app in headless Chrome with web security off (as the TV's web runtime lets the app reach
any address), presses remote keys and saves a screenshot:

```
SET='{"servers":[{"id":"a","name":"Home","url":"http://127.0.0.1:5055"}]}' LANG_AT=en-US \
  node dev/drive.mjs shot.png wait Back Down Enter wait
```

The app is plain JavaScript with no dependencies, and the build is only a zip.

## Credits

- [Frigate](https://github.com/blakeblackshear/frigate), which does all the real work. Frigate is a trademark of
  Frigate, Inc., named here only to say which NVR the app works with. The ship in the icon is drawn for this project
  and is not Frigate's logo.
- [Outfit](https://github.com/Outfitio/Outfit-Fonts) and [Manrope](https://github.com/davelab6/manrope), SIL Open
  Font License 1.1 (`app/fonts`).
- The photos in the screenshots are public domain (CC0) pictures from Wikimedia Commons, listed in
  `dev/make-demo.py`; they are downloaded by that script and not included here.

## License

MIT, see [LICENSE](LICENSE).
