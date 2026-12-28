package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"github.com/pablowinck/remotty/features/sessions"
)

// attention is what Claude Code's hooks run: it marks the hook's own tmux
// window so the page lights its dot. Only a wrong state is an error. Outside
// tmux, or with a tmux that is gone, it does nothing: a failing hook would show
// an error on every turn of that session, for a dot.
func attention(args []string) error {
	if len(args) != 1 || !slices.Contains([]string{"ask", "done", "clear"}, args[0]) {
		return errors.New("usage: remotty attention ask|done|clear")
	}
	socket, pane := tmuxSocketOf(os.Getenv("TMUX")), os.Getenv("TMUX_PANE")
	if socket != "" && pane != "" {
		sessions.Tmux{Socket: socket}.SetAttention(pane, args[0]) // best effort, see above
	}
	return nil
}

// tmuxSocketOf reads the socket from $TMUX ("path,server pid,session"); the
// path may hold a comma, the two numbers after it never do.
func tmuxSocketOf(env string) string {
	for range 2 {
		i := strings.LastIndex(env, ",")
		if i < 0 {
			return ""
		}
		env = env[:i]
	}
	return env
}

// attentionHooks: an event, the tool it matches ("" for all) and the state.
// The harness fires them, so the dot does not depend on the model remembering.
var attentionHooks = []struct{ event, matcher, state string }{
	{"PreToolUse", "AskUserQuestion", "ask"}, // a question it waits on
	// A permission prompt, about 6 s after it opens. Not PermissionRequest: any hook
	// there voids the user's CLAUDE_CODE_EVEN_MORE_DANGEROUSLY_SKIP_PERMISSIONS.
	{"Notification", "permission_prompt", "ask"},
	// Answered, maybe by another agent's send_keys. Not every tool: a background
	// subagent's calls would put out the question its parent still waits on.
	{"PostToolUse", "AskUserQuestion", "clear"},
	{"UserPromptSubmit", "", "clear"},
	{"Stop", "", "done"},
	{"StopFailure", "", "done"}, // a rate limit or an API error ended the turn
}

// hooks installs attentionHooks into Claude Code's user settings, keeping
// every other setting and hook. Running it again changes nothing.
func hooks(args []string, out io.Writer) error {
	if len(args) != 1 || args[0] != "install" {
		return errors.New("usage: remotty hooks install")
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	exe, _ = filepath.EvalSymlinks(exe)
	path, err := claudeSettingsPath()
	if err != nil {
		return err
	}
	changed, err := installHooks(path, exe)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "Changed %d hooks in %s. Claude Code sessions started from now on light their tab.\n", changed, path)
	return nil
}

func claudeSettingsPath() (string, error) {
	if d := os.Getenv("CLAUDE_CONFIG_DIR"); d != "" {
		return filepath.Join(d, "settings.json"), nil
	}
	home, err := os.UserHomeDir()
	return filepath.Join(home, ".claude", "settings.json"), err
}

func installHooks(path, exe string) (int, error) {
	settings := orderedObject{}
	b, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return 0, err
	}
	if len(bytes.TrimSpace(b)) > 0 {
		if err := json.Unmarshal(b, &settings); err != nil {
			return 0, fmt.Errorf("%s: %w", path, err) // never overwrite a file we could not read
		}
	}
	var events orderedObject
	if raw := settings.get("hooks"); raw != nil {
		if err := json.Unmarshal(raw, &events); err != nil {
			return 0, fmt.Errorf("%s: hooks: %w", path, err)
		}
	}
	changed, err := dropPermissionRequest(&events)
	if err != nil {
		return 0, fmt.Errorf("%s: hooks.PermissionRequest: %w", path, err)
	}
	for _, h := range attentionHooks {
		var groups []json.RawMessage // the user's own groups go back byte for byte
		if raw := events.get(h.event); raw != nil {
			if err := json.Unmarshal(raw, &groups); err != nil {
				return 0, fmt.Errorf("%s: hooks.%s: %w", path, h.event, err)
			}
		}
		if hasCommand(groups, " attention "+h.state) {
			continue
		}
		group, _ := marshal(hookGroup{Matcher: h.matcher, Hooks: []hookCommand{{Type: "command", Command: strconv.Quote(exe) + " attention " + h.state}}})
		events.set(h.event, append(groups, group))
		changed++
	}
	if changed == 0 {
		return 0, nil
	}
	settings.set("hooks", events)
	return changed, writeJSON(path, settings)
}

// dropPermissionRequest removes the hook installs before v1.7.4 added there, and
// the event itself once empty. It returns how many it removed.
func dropPermissionRequest(events *orderedObject) (int, error) {
	raw := events.get("PermissionRequest")
	if raw == nil {
		return 0, nil
	}
	var groups []json.RawMessage
	if err := json.Unmarshal(raw, &groups); err != nil {
		return 0, err
	}
	kept := slices.DeleteFunc(slices.Clone(groups), isOldAskGroup)
	removed := len(groups) - len(kept)
	if len(kept) > 0 && removed > 0 {
		events.set("PermissionRequest", kept)
	} else if removed > 0 {
		events.remove("PermissionRequest")
	}
	return removed, nil
}

// isOldAskGroup matches only what an install wrote: a group with one command,
// the quoted binary and " attention ask". A user's own command that also calls
// remotty does not unquote, so it stays.
func isOldAskGroup(raw json.RawMessage) bool {
	var g hookGroup
	if json.Unmarshal(raw, &g) != nil || len(g.Hooks) != 1 {
		return false
	}
	quoted, ok := strings.CutSuffix(g.Hooks[0].Command, " attention ask")
	exe, err := strconv.Unquote(quoted)
	return ok && err == nil && strings.Contains(filepath.Base(exe), "remotty")
}

// hookGroup is one entry of settings.json's hooks, keys in Claude Code's order.
type hookGroup struct {
	Matcher string        `json:"matcher"`
	Hooks   []hookCommand `json:"hooks"`
}

type hookCommand struct {
	Type    string `json:"type"`
	Command string `json:"command"`
}

// hasCommand reports whether a remotty attention hook with this state is
// there already, wherever the binary was when it was installed.
func hasCommand(groups []json.RawMessage, suffix string) bool {
	for _, raw := range groups {
		var g hookGroup
		json.Unmarshal(raw, &g) // a group of another shape holds no remotty hook
		for _, h := range g.Hooks {
			if strings.Contains(h.Command, "remotty") && strings.HasSuffix(h.Command, suffix) {
				return true
			}
		}
	}
	return false
}

// marshal is json.Marshal without HTML escaping: "&&" in a user's hook command
// stays "&&", not "\u0026\u0026".
func marshal(v any) (json.RawMessage, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	err := enc.Encode(v)
	return bytes.TrimRight(buf.Bytes(), "\n"), err
}

func writeJSON(path string, v any) error {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(v); err != nil {
		return err
	}
	b := bytes.TrimRight(buf.Bytes(), "\n")
	mode := os.FileMode(0o644)
	if real, err := filepath.EvalSymlinks(path); err == nil {
		path = real // a dotfiles symlink stays a symlink: the file it points to changes
		if fi, err := os.Stat(path); err == nil {
			mode = fi.Mode().Perm()
		}
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp := path + ".remotty-tmp" // rename, so a crash never leaves half a settings.json
	if err := os.WriteFile(tmp, append(b, '\n'), mode); err != nil {
		return err
	}
	if err := os.Chmod(tmp, mode); err != nil { // WriteFile's mode goes through the umask
		return err
	}
	return os.Rename(tmp, path)
}

// orderedObject is a JSON object that keeps its keys in file order, so adding
// hooks does not reshuffle the user's settings.json.
type orderedObject []struct {
	key   string
	value json.RawMessage
}

func (o orderedObject) get(key string) json.RawMessage {
	for _, f := range o {
		if f.key == key {
			return f.value
		}
	}
	return nil
}

func (o *orderedObject) set(key string, v any) {
	raw, _ := marshal(v)
	for i := range *o {
		if (*o)[i].key == key {
			(*o)[i].value = raw
			return
		}
	}
	*o = append(*o, struct {
		key   string
		value json.RawMessage
	}{key, raw})
}

func (o *orderedObject) remove(key string) {
	for i := range *o {
		if (*o)[i].key == key {
			*o = append((*o)[:i], (*o)[i+1:]...)
			return
		}
	}
}

func (o *orderedObject) UnmarshalJSON(b []byte) error {
	dec := json.NewDecoder(bytes.NewReader(b))
	if tok, err := dec.Token(); err != nil || tok != json.Delim('{') {
		return errors.New("not a JSON object")
	}
	for dec.More() {
		tok, err := dec.Token()
		if err != nil {
			return err
		}
		var value json.RawMessage
		if err := dec.Decode(&value); err != nil {
			return err
		}
		o.set(tok.(string), value)
	}
	return nil
}

func (o orderedObject) MarshalJSON() ([]byte, error) {
	var buf bytes.Buffer
	buf.WriteByte('{')
	for i, f := range o {
		if i > 0 {
			buf.WriteByte(',')
		}
		key, _ := json.Marshal(f.key)
		buf.Write(key)
		buf.WriteByte(':')
		buf.Write(f.value)
	}
	buf.WriteByte('}')
	return buf.Bytes(), nil
}
