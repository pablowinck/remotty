// Package sessions exposes the windows of one tmux session. tmux is the source of
// truth: agents keep running when the browser closes, and the same windows stay
// reachable over ssh/mosh.
package sessions

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Window is one tmux window, which the UI shows as one agent tab.
type Window struct {
	ID       string `json:"id"` // tmux window id, e.g. "@3"
	Index    int    `json:"index"`
	Name     string `json:"name"`
	Active   bool   `json:"active"`
	Bell     bool   `json:"bell"`
	Activity bool   `json:"activity"`
	Silence  bool   `json:"silence"` // idle long enough that the agent is probably waiting on you
	Folder   string `json:"folder"`  // "" when the window is in no folder
	Pinned   bool   `json:"pinned"`  // listed above every folder; its folder stays for when it is unpinned
	Seen     int64  `json:"seen"`    // unix ms a browser last opened it, 0 if never
	// "ask" (it waits on your answer), "done" (it finished while nobody looked)
	// or "": set by Claude Code's hooks through `remotty attention`.
	Attention string `json:"attention"`
}

// Tmux drives one session on one server socket. Socket is a tmux -S path, so
// tests run a private server that disappears with their temp dir; Session is
// the group every browser tab attaches to.
type Tmux struct {
	Socket  string
	Session string
}

var (
	windowIDPattern = regexp.MustCompile(`^@[0-9]+$`)
	ErrBadWindowID  = errors.New("invalid window id")
	ErrBadName      = errors.New("invalid window name")
	ErrNoWindow     = errors.New("no such window")
	ErrBadKey       = errors.New("invalid key")
)

// The folder goes last: tmux escapes a tab in window_name but not in an option,
// and a folder with a tab in it (validName refuses one, but tmux set by hand
// does not) split "jobs\tmovvia" + "seo" into folder "jobs", name "movvia\tseo":
// the agent showed outside the folder however often it was moved in.
const listFormat = "#{window_id}\t#{window_index}\t#{window_active}\t#{window_bell_flag}\t#{window_activity_flag}\t#{window_silence_flag}\t#{" + pinnedOption + "}\t#{" + seenOption + "}\t#{" + attentionOption + "}\t#{window_name}\t#{" + folderOption + "}"

func (t Tmux) run(args ...string) (string, error) {
	out, err := exec.Command("tmux", append([]string{"-S", t.Socket}, args...)...).CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("tmux %s: %w: %s", args[0], err, strings.TrimSpace(string(out)))
	}
	return string(out), nil
}

// Ensure creates the session if it does not exist yet. With -S tmux does not
// create the socket's directory, and /tmp (where the default one lives) is
// wiped at every boot: without this, after a reboot no agent could be created.
// 0700 because tmux refuses a socket directory other users can read.
func (t Tmux) Ensure() error {
	if _, err := t.run("has-session", "-t", "="+t.Session); err == nil {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(t.Socket), 0o700); err != nil {
		return err
	}
	_, err := t.run(append([]string{"new-session", "-d", "-s", t.Session}, inHome()...)...)
	return err
}

// inHome starts new windows in ~: under launchd the server's own directory is /.
func inHome() []string {
	if home, err := os.UserHomeDir(); err == nil {
		return []string{"-c", literal(home)}
	}
	return nil
}

// literal keeps a name or directory as given: tmux expands formats in -n, -c
// and rename-window, so a tab named "#hotfix" became the host name plus "otfix".
func literal(s string) string { return strings.ReplaceAll(s, "#", "##") }

// inSession runs a command that needs the session. If the session vanished
// (kill-server over ssh, the last window exiting), it recreates it and retries
// once, so a long-running server never gets stuck answering errors.
func (t Tmux) inSession(args ...string) (string, error) {
	out, err := t.run(args...)
	if err == nil {
		return out, nil
	}
	if ensureErr := t.Ensure(); ensureErr != nil {
		return "", err
	}
	return t.run(args...)
}

// List returns the session's windows in index order.
func (t Tmux) List() ([]Window, error) {
	out, err := t.inSession("list-windows", "-t", "="+t.Session, "-F", listFormat)
	if err != nil {
		return nil, err
	}
	return parseWindows(out), nil
}

func parseWindows(out string) []Window {
	windows := []Window{}
	for _, line := range strings.Split(strings.TrimRight(out, "\n"), "\n") { // not TrimSpace: it eats the tab before an empty folder
		f := strings.SplitN(line, "\t", 11)
		if len(f) != 11 {
			continue
		}
		var index int
		fmt.Sscan(f[1], &index)
		seen, _ := strconv.ParseInt(f[7], 10, 64) // empty: never opened
		windows = append(windows, Window{
			ID: f[0], Index: index, Active: f[2] == "1",
			Bell: f[3] == "1", Activity: f[4] == "1", Silence: f[5] == "1", Pinned: f[6] == "1", Seen: seen, Attention: f[8], Name: f[9], Folder: f[10],
		})
	}
	return windows
}

// Create opens a new window running the user's shell and returns its id.
func (t Tmux) Create(name string) (string, error) { return t.CreateAt(name, "") }

// CreateAt is Create starting in directory dir; "" is the home directory.
func (t Tmux) CreateAt(name, dir string) (string, error) {
	if err := validName(name); err != nil {
		return "", err
	}
	args := []string{"new-window", "-d", "-P", "-F", "#{window_id}", "-t", "=" + t.Session + ":"}
	if dir != "" {
		args = append(args, "-c", literal(dir))
	} else {
		args = append(args, inHome()...)
	}
	if name != "" {
		args = append(args, "-n", literal(name))
	}
	out, err := t.inSession(args...)
	return strings.TrimSpace(out), err
}

// Rename changes a window's name.
func (t Tmux) Rename(id, name string) error {
	if err := validName(name); err != nil || name == "" {
		return ErrBadName
	}
	if err := t.checkWindow(id); err != nil {
		return err
	}
	_, err := t.run("rename-window", "-t", id, literal(name))
	return err
}

const pinnedOption = "@remotty-pinned"

// seenOption is when a browser last opened the window, for the "Recent first"
// list. In tmux, not the browser, so every device sees the same order.
const seenOption = "@remotty-seen"

// SetPinned pins window id above the folders, or unpins it. A window option,
// like its folder, so every client sees the same pins.
func (t Tmux) SetPinned(id string, on bool) error {
	if !windowIDPattern.MatchString(id) {
		return ErrBadWindowID
	}
	if !t.hasWindow(id) {
		return ErrNoWindow
	}
	if !on {
		_, err := t.run("set-option", "-w", "-u", "-t", id, pinnedOption)
		return err
	}
	_, err := t.run("set-option", "-w", "-t", id, pinnedOption, "1")
	return err
}

// Move puts window id right before (or after) window target, then closes the
// gaps so indexes stay 1..N: the Alt+N hotkeys follow the index, and so does
// every other client (ssh, mosh) of the same session.
func (t Tmux) Move(id, target string, after bool) error {
	if !windowIDPattern.MatchString(id) || !windowIDPattern.MatchString(target) {
		return ErrBadWindowID
	}
	if !t.hasWindow(id) || !t.hasWindow(target) {
		return ErrNoWindow
	}
	if id == target {
		return nil
	}
	side := "-b"
	if after {
		side = "-a"
	}
	_, err := t.run("move-window", side, "-s", id, "-t", target, ";", "move-window", "-r", "-t", "="+t.Session)
	return err
}

// hasWindow reports whether window id is in this session. Existing anywhere on
// the server is not enough: a window closed undoably waits in the hidden
// session, and attaching to it left the tab on the session's active window, so
// its keystrokes reached another agent; a drop next to it moved the dragged
// window into hiding with no timer to ever end it.
func (t Tmux) hasWindow(id string) bool {
	out, _ := t.run("list-windows", "-t", "="+t.Session, "-F", "#{window_id}")
	return slices.Contains(strings.Fields(out), id)
}

// Close kills a window and whatever runs in it. Only one of this session's:
// the socket is the user's own tmux, where other sessions are not ours to kill.
func (t Tmux) Close(id string) error {
	if err := t.checkWindow(id); err != nil {
		return err
	}
	if err := t.keepSessionPast(id); err != nil {
		return err
	}
	_, err := t.run("kill-window", "-t", id)
	return err
}

// AttachCommand returns the argv that attaches a fresh grouped client to one
// window. Each browser tab gets its own grouped session, so tabs can view
// different windows at once; destroy-unattached removes it when the tab closes.
// The status bar goes off in that session only: the page already lists the
// windows, and the line is worth more to the terminal. The user's own session,
// seen over ssh or mosh, keeps whatever it had.
func (t Tmux) AttachCommand(id string) ([]string, error) {
	if !windowIDPattern.MatchString(id) {
		return nil, ErrBadWindowID
	}
	// If select-window fails, tmux still attaches the client to the active
	// window, and the tab's keystrokes would reach a different agent.
	if !t.hasWindow(id) {
		return nil, ErrNoWindow
	}
	t.forwardLinks()
	t.run("set-option", "-w", "-t", id, seenOption, strconv.FormatInt(time.Now().UnixMilli(), 10)) // best effort: only the order suffers
	t.clearAttention(id)
	return []string{
		"tmux", "-S", t.Socket,
		"new-session", "-t", "=" + t.Session,
		";", "set-option", "destroy-unattached", "on",
		";", "set-option", "status", "off",
		// Claude Code, vim and friends copy by printing OSC 52 themselves. The
		// tmux default ("external") drops that; "on" forwards it to the page,
		// which only ever writes the clipboard. Server-wide: it is one option.
		";", "set-option", "-s", "set-clipboard", "on",
		";", "select-window", "-t", id,
	}, nil
}

// Tmux strips OSC 8 links (Claude Code prints them) unless the outer
// terminal has the hyperlinks feature. It is read when a client attaches, so it
// is set before; appended once, never over what the user configured.
func (t Tmux) forwardLinks() {
	if out, _ := t.run("show-options", "-s", "terminal-features"); !strings.Contains(out, "xterm*:hyperlinks") {
		t.run("set-option", "-sa", "terminal-features", "xterm*:hyperlinks")
	}
}

// Names are passed as argv, never through a shell. What remains: control
// characters corrupting the terminal, absurd lengths, a leading "-" that tmux
// parses as a flag, and a trailing ";" that tmux takes as a command separator.
func validName(name string) error {
	if len(name) > 64 || strings.HasPrefix(name, "-") || strings.HasSuffix(name, ";") {
		return ErrBadName
	}
	for _, r := range name {
		if r < 0x20 || r == 0x7f {
			return ErrBadName
		}
	}
	return nil
}
