package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"strings"

	"github.com/pablowinck/remotty/features/sessions"
)

// errEmptyText exits 2, apart from a missing window (1): a script can tell
// "nothing to send" from "nowhere to send it".
var errEmptyText = errors.New("send: empty text")

// send types text into a window as a paste, then presses Enter: what the MCP
// send_text does, for scripts and agents without MCP. The target is a window
// id ("@3") or its exact name; the text comes from stdin when omitted or "-".
func send(args []string, stdin io.Reader) error {
	fs := flag.NewFlagSet("send", flag.ContinueOnError)
	socket := fs.String("tmux-socket", "", "tmux socket path (default: tmux's own default socket, as serve)")
	session := fs.String("session", "main", "tmux session whose windows it reaches, as serve")
	if err := fs.Parse(args); err != nil {
		return err
	}
	rest := fs.Args()
	if len(rest) < 1 || len(rest) > 2 {
		return errors.New("usage: remotty send [flags] ID|NAME [TEXT|-]")
	}
	text, err := sendText(rest[1:], stdin)
	if err != nil {
		return err
	}
	tm := sessions.Tmux{Socket: tmuxSocket(*socket), Session: *session}
	id, err := windowNamed(tm, rest[0])
	if err != nil {
		return err
	}
	return tm.SendText(id, text, true)
}

// sendText drops the trailing newline of a file or heredoc: the Enter is sent
// on its own, and a second one would submit an empty line.
func sendText(arg []string, stdin io.Reader) (string, error) {
	text := ""
	if len(arg) == 1 && arg[0] != "-" {
		text = arg[0]
	} else {
		b, err := io.ReadAll(stdin)
		if err != nil {
			return "", err
		}
		text = strings.TrimRight(string(b), "\r\n")
	}
	if strings.TrimSpace(text) == "" {
		return "", errEmptyText
	}
	return text, nil
}

// windowNamed takes an id as is (SendText checks it exists) and resolves a name
// that exactly one window has.
func windowNamed(tm sessions.Tmux, target string) (string, error) {
	if strings.HasPrefix(target, "@") {
		return target, nil
	}
	windows, err := tm.List()
	if err != nil {
		return "", err
	}
	var ids []string
	for _, w := range windows {
		if w.Name == target {
			ids = append(ids, w.ID)
		}
	}
	switch len(ids) {
	case 0:
		return "", fmt.Errorf("no window named %q", target)
	case 1:
		return ids[0], nil
	}
	return "", fmt.Errorf("%d windows named %q (%s): pass the id", len(ids), target, strings.Join(ids, " "))
}
