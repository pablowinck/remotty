package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/pablowinck/remotty/features/sessions"
)

// sendTmux is a private tmux server with a `cat` window named "central": cat
// echoes each line it gets, so a second copy on screen proves the Enter.
func sendTmux(t *testing.T) (sessions.Tmux, string) {
	t.Helper()
	t.Setenv("SHELL", "/bin/sh") // fast and the same for everyone
	dir, err := os.MkdirTemp("", "rt") // short: a unix socket path has a 104-byte limit
	if err != nil {
		t.Fatal(err)
	}
	tm := sessions.Tmux{Socket: filepath.Join(dir, "tmux.sock"), Session: "main"}
	t.Cleanup(func() {
		exec.Command("tmux", "-S", tm.Socket, "kill-server").Run()
		os.RemoveAll(dir)
	})
	if err := tm.Ensure(); err != nil {
		t.Fatal(err)
	}
	id, err := tm.Create("central")
	if err != nil {
		t.Fatal(err)
	}
	if err := tm.SendText(id, "exec cat", true); err != nil {
		t.Fatal(err)
	}
	time.Sleep(300 * time.Millisecond)
	return tm, id
}

func waitCount(t *testing.T, tm sessions.Tmux, id, want string, n int) {
	t.Helper()
	var screen string
	for range 50 {
		screen, _ = tm.Capture(id, 0)
		if strings.Count(screen, want) >= n {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatalf("screen of %s never showed %q %d times:\n%s", id, want, n, screen)
}

func TestSendByNameFromStdinSubmitsIt(t *testing.T) {
	tm, id := sendTmux(t)
	args := []string{"-tmux-socket", tm.Socket, "central", "-"}
	if err := send(args, strings.NewReader("oi \"aspas\"\nlinha2-fim\n")); err != nil {
		t.Fatal(err)
	}
	waitCount(t, tm, id, `oi "aspas"`, 2)
	waitCount(t, tm, id, "linha2-fim", 2) // typed once, echoed by cat after the Enter
}

func TestSendByIDWithTextArgument(t *testing.T) {
	tm, id := sendTmux(t)
	if err := send([]string{"-tmux-socket", tm.Socket, id, "por-id"}, strings.NewReader("")); err != nil {
		t.Fatal(err)
	}
	waitCount(t, tm, id, "por-id", 2)
}

func TestSendRefusesMissingAmbiguousAndEmpty(t *testing.T) {
	tm, _ := sendTmux(t)
	sock := []string{"-tmux-socket", tm.Socket}
	if err := send(append(sock, "nao-existe", "x"), nil); err == nil || errors.Is(err, errEmptyText) {
		t.Fatalf("missing name: %v", err)
	}
	if err := send(append(sock, "@999", "x"), nil); !errors.Is(err, sessions.ErrNoWindow) {
		t.Fatalf("missing id: %v", err)
	}
	if err := send(append(sock, "central", "-"), strings.NewReader(" \n")); !errors.Is(err, errEmptyText) {
		t.Fatalf("empty stdin: %v", err)
	}
	if _, err := tm.Create("central"); err != nil {
		t.Fatal(err)
	}
	if err := send(append(sock, "central", "x"), nil); err == nil || !strings.Contains(err.Error(), "2 windows") {
		t.Fatalf("ambiguous name: %v", err)
	}
}
