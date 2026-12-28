package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestTmuxSocketOf(t *testing.T) {
	for env, want := range map[string]string{
		"/tmp/tmux-1000/default,1234,0": "/tmp/tmux-1000/default",
		"/tmp/a,b/sock,1234,0":          "/tmp/a,b/sock", // a comma in the path stays
		"":                              "",
		"garbage":                       "",
	} {
		if got := tmuxSocketOf(env); got != want {
			t.Errorf("tmuxSocketOf(%q) = %q, want %q", env, got, want)
		}
	}
}

// Outside tmux (a Claude started in a plain terminal) the hook does nothing and
// never fails, or every turn of that session would show a hook error.
func TestAttentionOutsideTmuxIsANoOp(t *testing.T) {
	t.Setenv("TMUX", "")
	t.Setenv("TMUX_PANE", "")
	if err := attention([]string{"done"}); err != nil {
		t.Fatal(err)
	}
	if err := attention(nil); err == nil { // anchor: the same function does refuse bad use
		t.Fatal("no state accepted")
	}
}

// A $TMUX whose server is gone (an agent outliving a tmux restart) must not
// fail the hook either; a wrong state still does, wherever it runs.
func TestAttentionWithADeadTmuxIsANoOp(t *testing.T) {
	t.Setenv("TMUX", filepath.Join(t.TempDir(), "gone.sock")+",1,0")
	t.Setenv("TMUX_PANE", "%3")
	if err := attention([]string{"done"}); err != nil {
		t.Fatalf("dead tmux failed the hook: %v", err)
	}
	if err := attention([]string{"maybe"}); err == nil {
		t.Fatal("unknown state accepted")
	}
}

const userSettings = `{
  "env": {"A": "1"},
  "model": "opus",
  "hooks": {
    "Stop": [{"matcher": "", "hooks": [{"type": "command", "command": "notify.sh stop"}]}],
    "PreToolUse": [{"matcher": "Bash", "hooks": [{"type": "command", "command": "guard.sh && echo <ok>", "timeout": 10}]}]
  },
  "statusLine": {"type": "command", "command": "line.sh"}
}`

func TestInstallHooksKeepsTheUserSettings(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.json")
	os.WriteFile(path, []byte(userSettings), 0o644)
	added, err := installHooks(path, "/opt/bin/remotty")
	if err != nil {
		t.Fatal(err)
	}
	if added != len(attentionHooks) {
		t.Fatalf("added %d hooks, want %d", added, len(attentionHooks))
	}
	b, _ := os.ReadFile(path)
	got := string(b)
	// Keys keep their order: env, model, hooks, statusLine.
	if !(strings.Index(got, `"env"`) < strings.Index(got, `"model"`) && strings.Index(got, `"model"`) < strings.Index(got, `"hooks"`) && strings.Index(got, `"hooks"`) < strings.Index(got, `"statusLine"`)) {
		t.Fatalf("keys reordered:\n%s", got)
	}
	var s struct {
		Env   map[string]string `json:"env"`
		Hooks map[string][]struct {
			Matcher string                     `json:"matcher"`
			Hooks   []struct{ Command string } `json:"hooks"`
		} `json:"hooks"`
		StatusLine struct{ Command string } `json:"statusLine"`
	}
	if err := json.Unmarshal(b, &s); err != nil {
		t.Fatal(err)
	}
	// The user's own hooks go back as written: no "\u0026" for "&&", no key sorting.
	if !strings.Contains(strings.Join(strings.Fields(got), ""), `{"type":"command","command":"guard.sh&&echo<ok>","timeout":10}`) {
		t.Fatalf("user hook rewritten:\n%s", got)
	}
	if s.Env["A"] != "1" || s.StatusLine.Command != "line.sh" {
		t.Fatalf("user settings lost: %s", got)
	}
	stop := s.Hooks["Stop"]
	if len(stop) != 2 || stop[0].Hooks[0].Command != "notify.sh stop" || stop[1].Hooks[0].Command != `"/opt/bin/remotty" attention done` {
		t.Fatalf("Stop hooks: %+v", stop)
	}
	if ask := s.Hooks["PreToolUse"]; len(ask) != 2 || ask[1].Matcher != "AskUserQuestion" || ask[1].Hooks[0].Command != `"/opt/bin/remotty" attention ask` {
		t.Fatalf("PreToolUse hooks: %+v", ask)
	}
	if n := s.Hooks["Notification"]; len(n) != 1 || n[0].Matcher != "permission_prompt" || n[0].Hooks[0].Command != `"/opt/bin/remotty" attention ask` {
		t.Fatalf("Notification hooks: %+v", n)
	}
	if strings.Contains(got, "PermissionRequest") { // any hook there voids the skip-permissions variable
		t.Fatalf("PermissionRequest installed:\n%s", got)
	}
}

const oldAsk = `{"matcher":"","hooks":[{"type":"command","command":"\"/old/bin/remotty\" attention ask"}]}`

// An install before v1.7.4 left a PermissionRequest hook: the next one takes it
// out, also when every other hook is already there.
func TestInstallHooksRemovesTheOldPermissionRequest(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.json")
	if _, err := installHooks(path, "/opt/bin/remotty"); err != nil {
		t.Fatal(err)
	}
	want, _ := os.ReadFile(path)
	old := strings.Replace(string(want), `"hooks": {`, `"hooks": {"PermissionRequest": [`+oldAsk+`],`, 1)
	os.WriteFile(path, []byte(old), 0o644)
	changed, err := installHooks(path, "/opt/bin/remotty")
	if err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(path); changed != 1 || string(got) != string(want) {
		t.Fatalf("changed %d, want 1 and the old hook gone:\n%s", changed, got)
	}
}

func TestInstallHooksKeepsTheUserPermissionRequests(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.json")
	mine := `{"matcher":"Bash","hooks":[{"type":"command","command":"approve.sh && echo ok","timeout":10}]}`
	chained := `{"matcher":"","hooks":[{"type":"command","command":"\"/x/log.sh\" && \"/old/bin/remotty\" attention ask"}]}`
	os.WriteFile(path, []byte(`{"hooks":{"PermissionRequest":[`+mine+`,`+oldAsk+`,`+chained+`]}}`), 0o644)
	if _, err := installHooks(path, "/opt/bin/remotty"); err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(path)
	var s struct {
		Hooks map[string]json.RawMessage `json:"hooks"`
	}
	if err := json.Unmarshal(b, &s); err != nil {
		t.Fatal(err)
	}
	var got bytes.Buffer
	json.Compact(&got, s.Hooks["PermissionRequest"])
	if want := `[` + mine + `,` + chained + `]`; got.String() != want {
		t.Fatalf("PermissionRequest = %s\nwant %s", got.String(), want)
	}
}

func TestInstallHooksTwiceAddsNothing(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.json")
	if _, err := installHooks(path, "/opt/bin/remotty"); err != nil { // no file yet: created
		t.Fatal(err)
	}
	first, _ := os.ReadFile(path)
	added, err := installHooks(path, "/usr/local/bin/remotty") // moved binary: still the same hooks
	if err != nil {
		t.Fatal(err)
	}
	if again, _ := os.ReadFile(path); added != 0 || string(again) != string(first) {
		t.Fatalf("second install added %d and changed the file:\n%s", added, again)
	}
}

// Dotfiles repos link settings.json in: the link and the file's mode survive.
func TestInstallHooksKeepsASymlinkAndTheMode(t *testing.T) {
	dir := t.TempDir()
	real, link := filepath.Join(dir, "dotfiles.json"), filepath.Join(dir, "settings.json")
	os.WriteFile(real, []byte(`{"model": "opus"}`), 0o600)
	os.Chmod(real, 0o600)
	if err := os.Symlink(real, link); err != nil {
		t.Fatal(err)
	}
	if _, err := installHooks(link, "/opt/bin/remotty"); err != nil {
		t.Fatal(err)
	}
	if fi, _ := os.Lstat(link); fi.Mode()&os.ModeSymlink == 0 {
		t.Fatal("settings.json is no longer a symlink")
	}
	fi, _ := os.Stat(real)
	if fi.Mode().Perm() != 0o600 {
		t.Fatalf("mode %v, want 0600", fi.Mode().Perm())
	}
	if b, _ := os.ReadFile(real); !strings.Contains(string(b), "attention done") { // anchor: the hooks did land, in the linked file
		t.Fatalf("hooks not written to the linked file: %s", b)
	}
}

func TestInstallHooksLeavesABrokenFileAlone(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.json")
	broken := `{"model": "opus",` // a half-edited file
	os.WriteFile(path, []byte(broken), 0o644)
	if _, err := installHooks(path, "/opt/bin/remotty"); err == nil {
		t.Fatal("broken settings accepted")
	}
	if b, _ := os.ReadFile(path); string(b) != broken {
		t.Fatalf("broken settings overwritten: %s", b)
	}
}
