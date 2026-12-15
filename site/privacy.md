---
title: "Privacy · remotty"
description: "remotty collects nothing: no analytics, no telemetry, no cookies on this site. What the program itself stores on your machine, and where."
url: https://remotty.tech/privacy
---

# Privacy

## This website

remotty.tech is a set of static pages and two small functions. `/api/stars` asks GitHub's public API for the repository's star count so the GitHub button can show it. `/api/rate` keeps the 1 to 5 star ratings under blog posts: each vote is stored as the post's name and the number of stars, with nothing about who voted, and your browser remembers locally that you voted so it does not ask again. Your browser only talks to remotty.tech. The site sets no cookies, runs no analytics or tracking script and loads nothing from another origin: no fonts, no CDN, no embeds. The hosting provider (Vercel) keeps standard request logs, as every web server does. Search engines report to the author which searches led to the site, in aggregate, through Google Search Console.

## The program

remotty runs on your own machine and talks to nobody but your own devices. It has no analytics, no telemetry, no crash reporting and no update check. Its browser tests fail if the page ever requests anything outside its own origin.

What it stores stays on the host, in `~/.local/state/remotty`, with file mode 0600:

- hashes (SHA-256) of the pairing code and of each device token, never the token itself;
- each paired device's name and expiry, which moves 30 days ahead on each use;
- files and voice notes you attach, under `uploads/`, until you delete them;
- snapshots of the tab layout (names, folders, directories) so you can restore it after a restart.

The agents themselves, and whatever they send to their model providers, are outside remotty: it shows their terminals, it does not intercept their connections to model providers.

## Contact

Questions go to the issue tracker on [GitHub](https://github.com/pablowinck/remotty/issues); the [contact page](https://remotty.tech/contact) says how to report a bug or a security problem.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
