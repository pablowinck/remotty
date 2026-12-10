# Watch apps

Small apps that put remotty's agents on a wrist: the last reply, the tabs and
whether they need you, Yes/No buttons and a voice note. One directory per watch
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

To add a platform: a new directory here with its own README (how to build and
install it), its pure logic under a plain `node --test` (or the platform's test
runner) with no device SDK needed, and that test added to `scripts/check.sh`.
