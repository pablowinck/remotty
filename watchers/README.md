# Watch apps

Small apps that put remotty's agents on a wrist: the last reply, the tabs that
need you, a yes/no answer and a voice note. One directory per watch
platform:

| directory | platform |
|---|---|
| [`zepp-os/`](zepp-os/) | Zepp OS 4 (Amazfit), built with the Zeus CLI |

A watch never talks to remotty directly. It talks to a **bridge**: a small HTTP
server on the remotty host that reads the tabs and types into them with
`remotty send <window> -`. The bridge contract in
[`zepp-os/README.md`](zepp-os/README.md#bridge-contract) is the shared interface:
an app for another watch (Wear OS, Garmin, Pebble...) speaks the same three
requests, so one bridge serves them all.

`GET /estado` may say outright that the last reply waits for a yes/no with an
optional `"pergunta": true` in `resposta`; without it a watch reads the text
(a reply ending in `(sim/não)` is a question). A bridge that never sends it
keeps working.

`POST /voz` carries the recording exactly as the watch wrote it. On Zepp OS
that is Zepp's own Opus container (length-prefixed packets, not Ogg; see the
contract). The reference bridge wraps it in Ogg, saves it and types only the
file's path into an agent, whose own harness transcribes it.

To add a platform: a new directory here with its own README (how to build and
install it), its pure logic under a plain `node --test` (or the platform's test
runner) with no device SDK needed, and that test added to `scripts/check.sh`.
