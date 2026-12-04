package sessions

import (
	"os/exec"
	"strings"
	"testing"
	"time"
)

func attentionOf(t *testing.T, tm Tmux, id string) string {
	t.Helper()
	for _, w := range mustList(t, tm) {
		if w.ID == id {
			return w.Attention
		}
	}
	t.Fatalf("window %s not listed", id)
	return ""
}

func firstPane(t *testing.T, tm Tmux, id string) string {
	t.Helper()
	out, err := tm.run("display-message", "-p", "-t", id, "#{pane_id}")
	if err != nil {
		t.Fatal(err)
	}
	return strings.TrimSpace(out)
}

func TestAttentionMarksTheHooksWindowAndClears(t *testing.T) {
	tm := newTestTmux(t)
	id, _ := tm.Create("agente")
	pane := firstPane(t, tm, id)
	for _, step := range []struct{ state, want string }{{"ask", "ask"}, {"clear", ""}, {"done", "done"}, {"clear", ""}} {
		if err := tm.SetAttention(pane, step.state); err != nil {
			t.Fatalf("%s: %v", step.state, err)
		}
		if got := attentionOf(t, tm, id); got != step.want {
			t.Fatalf("after %s: attention %q, want %q", step.state, got, step.want)
		}
	}
}

// Opening the tab is seeing it: the dot goes out.
func TestOpeningTheWindowClearsAttention(t *testing.T) {
	tm := newTestTmux(t)
	id, _ := tm.Create("agente")
	if err := tm.SetAttention(firstPane(t, tm, id), "done"); err != nil {
		t.Fatal(err)
	}
	if attentionOf(t, tm, id) != "done" {
		t.Fatal("anchor: done was not set")
	}
	if _, err := tm.AttachCommand(id); err != nil {
		t.Fatal(err)
	}
	if got := attentionOf(t, tm, id); got != "" {
		t.Fatalf("attention %q after opening the window", got)
	}
}

// An agent finishing or asking in the tab you are looking at lights nothing.
func TestAttentionStaysOffWhileTheWindowIsShown(t *testing.T) {
	tm := newTestTmux(t)
	id, _ := tm.Create("agente")
	pane := firstPane(t, tm, id)
	// A control-mode client needs no terminal and counts as showing the window,
	// like a browser tab's; it stays attached while its stdin is open.
	viewer := exec.Command("tmux", "-S", tm.Socket, "-C", "new-session", "-t", "="+tm.Session, ";", "select-window", "-t", id)
	stdin, _ := viewer.StdinPipe()
	if err := viewer.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { stdin.Close(); viewer.Wait() })
	for deadline := time.Now().Add(5 * time.Second); ; time.Sleep(50 * time.Millisecond) {
		out, _ := tm.run("display-message", "-p", "-t", id, "#{window_active_clients}")
		if strings.TrimSpace(out) == "1" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the viewer never showed the window")
		}
	}
	for _, state := range []string{"ask", "done"} {
		if err := tm.SetAttention(pane, state); err != nil {
			t.Fatal(err)
		}
		if got := attentionOf(t, tm, id); got != "" {
			t.Fatalf("%s lit a window being shown: %q", state, got)
		}
	}
}

func TestAttentionRefusesBadInput(t *testing.T) {
	tm := newTestTmux(t)
	id, _ := tm.Create("agente")
	if err := tm.SetAttention("%0; kill-server", "ask"); err != ErrBadPaneID {
		t.Fatalf("injected pane: %v", err)
	}
	if err := tm.SetAttention(firstPane(t, tm, id), "maybe"); err != ErrBadAttention {
		t.Fatalf("unknown state: %v", err)
	}
	if len(mustList(t, tm)) == 0 { // anchor: the server is alive, so the refusals above were refusals
		t.Fatal("tmux server gone")
	}
}
