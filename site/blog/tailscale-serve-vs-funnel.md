---
title: "Tailscale Serve vs Funnel: Private or Public Web Access"
description: "Tailscale Serve shares a local port only with your tailnet; Funnel opens it to the whole internet. Commands, ports, limits and which one a web terminal needs."
url: https://remotty.tech/blog/tailscale-serve-vs-funnel
datePublished: 2026-12-19
dateModified: 2026-12-19
---

# Tailscale Serve vs Funnel: Private or Public Web Access

Tailscale Serve vs Funnel comes down to who can open the URL. Serve shares a local port only with devices on your tailnet. Funnel shares it with the whole internet, including people who don't use Tailscale. Both give you HTTPS on the machine's `ts.net` name, but only Serve keeps strangers out.

## What tailscale serve does

[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) routes traffic from other devices on your tailnet to a service on this machine. Your access control rules apply to it like to any other service. Tailscale provisions a TLS certificate for the machine's tailnet name, so the phone gets real HTTPS while the service itself keeps speaking plain HTTP on localhost.

```
tailscale serve --bg 3000      # https://machine.tailnet.ts.net -> 127.0.0.1:3000
tailscale serve status         # what is shared right now
tailscale serve --bg 3000 off  # "off" at the end undoes the command
```

Serve needs HTTPS certificates enabled for the tailnet. If they are off, the first `tailscale serve` opens a consent page that turns them on. With `--bg`, the [CLI reference](https://tailscale.com/docs/reference/tailscale-cli/serve) says it keeps running until you disable it and resumes after a reboot.

Serve also tells the service who is asking. It adds `Tailscale-User-Login`, `Tailscale-User-Name` and `Tailscale-User-Profile-Pic` headers, and strips any copies a client tried to send. The headers are not set for traffic from tagged devices.

## What tailscale funnel does

[Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel) routes traffic from the broader internet to the same kind of local service. Anyone with the URL can reach it. The feature is still in beta and has firmer requirements:

- Tailscale v1.38.3 or later, MagicDNS and HTTPS certificates enabled.
- A `funnel` node attribute in the tailnet policy file. Approving the prompt on the first `tailscale funnel` adds one that lets members of the tailnet use Funnel.
- Public ports 443, 8443 or 10000 only. The local port behind it can be anything.
- Only DNS names in your tailnet's domain, so no custom domain.
- Bandwidth limits you cannot configure.

```
tailscale funnel --bg 3000     # public on https://machine.tailnet.ts.net
tailscale funnel status
tailscale funnel reset         # clear the whole Funnel config
```

These commands are in the [funnel CLI reference](https://tailscale.com/docs/reference/tailscale-cli/funnel). Funnel relay servers do not decrypt the traffic; TLS ends on your machine. But Funnel traffic carries no identity headers, and the docs describe it as open "for anyone to access", with no login of its own. Whatever the service shows, it shows to everyone.

## Tailscale Serve vs Funnel side by side

Tailscale Serve and Funnel compared, from Tailscale's docs

| Question | Serve | Funnel |
| --- | --- | --- |
| Who can open it | Devices on your tailnet, under your access rules | Anyone on the internet |
| Visitor needs Tailscale | Yes | No |
| Identity headers | Yes, for users | No |
| Public ports | Not public | 443, 8443, 10000 |
| Extra setup | HTTPS certificates on | HTTPS, MagicDNS, `funnel` node attribute |
| Good for | Admin panels, dashboards, terminals, dev servers | Webhooks, demos, sites meant to be public |

## One port, one answer

The [Serve docs](https://tailscale.com/docs/features/tailscale-serve) say a port cannot be used for Serve and Funnel at the same time. The most recent command decides: if `serve` configured the port last, it is completely private; if `funnel` did, it is completely public. Running `tailscale funnel` on a port you had served makes it public, so read both `status` commands before you leave.

"Private to the tailnet" means everyone you added to it. A new tailnet's [default policy](https://tailscale.com/docs/features/access-control/acls) lets every device reach every other. If other people share yours, replace that allow-all rule with [grants](https://tailscale.com/docs/features/access-control/grants) that name who may reach this machine; grants are deny-by-default, so an allow-all rule left beside them still lets everyone in.

![Diagram in two columns. tailscale serve: your own devices on the tailnet reach a service on 127.0.0.1 port 7681 over HTTPS, with identity headers, and strangers have no route. tailscale funnel: any browser on the internet reaches the same service through a relay on port 443, 8443 or 10000, and the app's own login is the only door.](https://remotty.tech/media/blog/tailscale-serve-vs-funnel-paths.webp)
Same service, same `ts.net` name: Serve keeps it inside your tailnet, Funnel puts it on the internet.

## Which one for a web terminal

Use Serve. A terminal page is a shell running as you, next to your SSH keys and API tokens. On Funnel, its own login would be the only thing between that shell and the internet.

[ttyd](https://github.com/tsl0922/ttyd), for example, offers HTTP basic auth (`-c user:password`) and is read-only unless you pass `-W`. That is fine on a private network and thin on a public one.

The safe setup is the same for any tool: bind the terminal to `127.0.0.1`, publish it with `tailscale serve`, and add a login or device check inside the app, because everyone on the tailnet can reach a served port. The options, from ttyd to tmux-aware clients, are in [tmux web access compared](https://remotty.tech/blog/tmux-web-browser).

Want tmux windows on your phone on that setup? remotty listens on loopback only, is published with `tailscale serve`, and lets in only devices you pair with a one-time code.

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
tailscale serve --bg 7681
remotty serve
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## When Funnel is the right call

Funnel fits when the visitor cannot join your tailnet: a webhook from GitHub or a payment provider, a demo for a client, a small site you mean to publish. Keep it to a service that is built for public traffic, give it its own authentication, and expect the fixed bandwidth limits.

For something you want to share with one or two people, inviting them to the tailnet and using Serve keeps the door closed to everyone else.

## FAQ

### What is the difference between tailscale serve and tailscale funnel?

Serve shares a local service with devices on your tailnet, under your access rules. Funnel shares it with the public internet: anyone with the URL can open it, even without Tailscale.

### Which ports can Tailscale Funnel use?

Funnel listens only on 443, 8443 and 10000. The local service behind it can use any port, so a server on 7681 can still be published on 443.

### Can Tailscale Funnel use a custom domain?

No. Tailscale's docs say Funnel can only use DNS names in your tailnet's domain, the machine's ts.net name.

### Does tailscale serve survive a reboot?

With --bg, yes. Tailscale's docs say Serve then runs in the background until you turn it off and resumes after a reboot or a tailscale down and up. Without --bg, it runs in the foreground and has to be started again by hand after a reboot.

### Is it safe to leave a funnel running?

Only for a service built to face the internet, with its own login. Funnel adds no login of its own and sends no identity headers, so check tailscale funnel status now and then and turn off what you no longer need.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
