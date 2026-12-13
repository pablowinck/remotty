package sessions

import (
	"strings"
	"testing"
	"time"
)

func hasWindow(t *testing.T, tm Tmux, id string) bool {
	t.Helper()
	windows, err := tm.List()
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	for _, w := range windows {
		if w.ID == id {
			return true
		}
	}
	return false
}

// alive reports whether window id still exists anywhere on the server.
func alive(tm Tmux, id string) bool {
	out, _ := tm.run("display-message", "-p", "-t", id, "#{window_id}")
	return strings.TrimSpace(out) == id
}

// ⌘W hides the window without killing what runs in it; ⌘Z brings the same
// window (same id, same process) back to the list.
func TestCloseUndoableHidesAndReopenBringsItBack(t *testing.T) {
	tm := newTestTmux(t)
	id, err := tm.Create("agente")
	if err != nil {
		t.Fatal(err)
	}
	if err := tm.CloseUndoable(id); err != nil {
		t.Fatalf("close: %v", err)
	}
	if hasWindow(t, tm, id) {
		t.Fatal("a closed window is still listed")
	}
	if !alive(tm, id) {
		t.Fatal("closing killed the window; it must stay alive until the grace ends")
	}
	back, err := tm.ReopenLast()
	if err != nil || back != id {
		t.Fatalf("reopen = %q, %v; want %q", back, err, id)
	}
	if !hasWindow(t, tm, id) {
		t.Fatal("the reopened window is not listed")
	}
	if _, err := tm.ReopenLast(); err != ErrNothingToReopen {
		t.Fatalf("second reopen = %v, want ErrNothingToReopen", err)
	}
}

func TestReopenTakesTheLastClosedFirst(t *testing.T) {
	tm := newTestTmux(t)
	a, _ := tm.Create("a")
	b, _ := tm.Create("b")
	tm.CloseUndoable(a)
	tm.CloseUndoable(b)
	if got, _ := tm.ReopenLast(); got != b {
		t.Fatalf("first reopen = %q, want the last closed %q", got, b)
	}
	if got, _ := tm.ReopenLast(); got != a {
		t.Fatalf("second reopen = %q, want %q", got, a)
	}
}

// After the grace period the window is really gone; reopening in time disarms
// the timer, so a window brought back is never killed behind the user's back.
func TestGraceEndsTheWindowUnlessReopened(t *testing.T) {
	old := CloseGrace
	CloseGrace = time.Second
	t.Cleanup(func() { CloseGrace = old })
	tm := newTestTmux(t)
	gone, _ := tm.Create("vai")
	kept, _ := tm.Create("fica")

	tm.CloseUndoable(kept)
	if got, _ := tm.ReopenLast(); got != kept {
		t.Fatalf("reopen = %q, want %q", got, kept)
	}
	tm.CloseUndoable(gone)

	deadline := time.Now().Add(5 * time.Second)
	for alive(tm, gone) && time.Now().Before(deadline) {
		time.Sleep(100 * time.Millisecond)
	}
	if alive(tm, gone) {
		t.Fatal("a closed window outlived its grace period")
	}
	if !alive(tm, kept) || !hasWindow(t, tm, kept) {
		t.Fatal("a reopened window was killed by its old timer") // anchor: the timer did run, above
	}
	if _, err := tm.ReopenLast(); err != ErrNothingToReopen {
		t.Fatalf("reopen after the grace = %v, want ErrNothingToReopen", err)
	}
}

// A closed window still exists, in the hidden session, but it is no longer one
// of ours: a tab reconnecting to it, or a drop beside it, must be refused.
func TestAClosedWindowIsNoLongerAddressable(t *testing.T) {
	tm := newTestTmux(t)
	id, _ := tm.Create("fechada")
	other, _ := tm.Create("outra")
	if _, err := tm.AttachCommand(id); err != nil {
		t.Fatalf("anchor: attaching before the close failed: %v", err)
	}
	if err := tm.CloseUndoable(id); err != nil {
		t.Fatal(err)
	}
	if _, err := tm.AttachCommand(id); err != ErrNoWindow {
		t.Errorf("AttachCommand(closed) = %v, want ErrNoWindow", err)
	}
	if err := tm.Move(other, id, false); err != ErrNoWindow {
		t.Errorf("Move next to a closed window = %v, want ErrNoWindow", err)
	}
	if !hasWindow(t, tm, other) {
		t.Error("the dragged window left the session")
	}
	// Nor can it be renamed or killed for good, behind the undo.
	if err := tm.Rename(id, "renomeada"); err != ErrNoWindow {
		t.Errorf("Rename(closed) = %v, want ErrNoWindow", err)
	}
	if err := tm.Close(id); err != ErrNoWindow {
		t.Errorf("Close(closed) = %v, want ErrNoWindow", err)
	}
	if !alive(tm, id) {
		t.Error("Close killed a window outside the session")
	}
	if back, err := tm.ReopenLast(); err != nil || back != id {
		t.Errorf("reopen = %q, %v; want %q", back, err, id)
	}
	if err := tm.Rename(id, "renomeada"); err != nil {
		t.Errorf("anchor: renaming it once back failed: %v", err)
	}
}

func TestCloseUndoableRejectsBadAndMissingIDs(t *testing.T) {
	tm := newTestTmux(t)
	if err := tm.CloseUndoable("@1;x"); err != ErrBadWindowID {
		t.Errorf("bad id = %v", err)
	}
	if err := tm.CloseUndoable("@999"); err != ErrNoWindow {
		t.Errorf("missing id = %v", err)
	}
}

// Closing the only window used to end the session, and the folder list lives
// in a session option: ⌘W on the last tab wiped every folder, and ⌘Z brought
// the tab back outside its folder.
func TestClosingTheLastWindowKeepsTheFolders(t *testing.T) {
	tm := newTestTmux(t)
	windows, err := tm.List()
	if err != nil || len(windows) != 1 {
		t.Fatalf("list = %v, %v; want the one window Ensure made", windows, err)
	}
	id := windows[0].ID
	if err := tm.AddFolder("jobs"); err != nil {
		t.Fatal(err)
	}
	if err := tm.SetFolder(id, "jobs"); err != nil {
		t.Fatal(err)
	}
	if err := tm.CloseUndoable(id); err != nil {
		t.Fatalf("close: %v", err)
	}
	if hasWindow(t, tm, id) {
		t.Fatal("a closed window is still listed") // anchor: it really closed
	}
	if f, err := tm.Folders(); err != nil || len(f) != 1 || f[0] != "jobs" {
		t.Fatalf("folders after closing the last window = %q, %v; want [jobs]", f, err)
	}
	if back, err := tm.ReopenLast(); err != nil || back != id {
		t.Fatalf("reopen = %q, %v; want %q", back, err, id)
	}
	windows, _ = tm.List()
	for _, w := range windows {
		if w.ID == id && w.Folder != "jobs" {
			t.Fatalf("the reopened window is in folder %q, want jobs", w.Folder)
		}
	}
}

// Close (the confirm menu, MCP close_agent) skipped the guard CloseUndoable has:
// killing the only window ended the session and its folder list with it.
func TestCloseOfTheLastWindowKeepsTheFolders(t *testing.T) {
	tm := newTestTmux(t)
	windows, err := tm.List()
	if err != nil || len(windows) != 1 {
		t.Fatalf("list = %v, %v; want the one window Ensure made", windows, err)
	}
	if err := tm.AddFolder("jobs"); err != nil {
		t.Fatal(err)
	}
	// Anchor by name: a tmux server that died with the session reuses the id.
	if err := tm.Rename(windows[0].ID, "doomed"); err != nil {
		t.Fatal(err)
	}
	if err := tm.Close(windows[0].ID); err != nil {
		t.Fatalf("close: %v", err)
	}
	after, err := tm.List()
	if err != nil || len(after) != 1 || after[0].Name == "doomed" {
		t.Fatalf("after close = %v, %v; want only a fresh shell", after, err) // anchor: it really closed
	}
	if f, err := tm.Folders(); err != nil || len(f) != 1 || f[0] != "jobs" {
		t.Fatalf("folders after closing the last window = %q, %v; want [jobs]", f, err)
	}
}
